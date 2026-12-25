from __future__ import annotations

import html
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone as dt_timezone
from email.utils import parsedate_to_datetime

from django.db import transaction
from django.utils import timezone

from .models import Job, Skill

USER_AGENT = 'TheadalJobServer/1.0 (+http://localhost:5174)'
REQUEST_TIMEOUT = 10
AUTO_SYNC_TTL_SECONDS = 300

_sync_lock = threading.Lock()
_sync_state = {
    'last_synced_at': None,
    'last_synced_ts': 0.0,
    'in_progress': False,
    'sources': {},
    'last_summary': {
        'fetched': 0,
        'created': 0,
        'updated': 0,
        'sources': {},
    },
}

_HTML_TAG_RE = re.compile(r'<[^>]+>')
_WS_RE = re.compile(r'\s+')


def _clean_html(raw: str | None, limit: int = 3000) -> str:
    if not raw:
        return ''
    text = html.unescape(str(raw))
    text = re.sub(r'<\s*(br|p|div|li|h[1-6])\b[^>]*>', '\n', text, flags=re.IGNORECASE)
    text = _HTML_TAG_RE.sub(' ', text)
    lines = [_WS_RE.sub(' ', line).strip() for line in text.splitlines()]
    cleaned = '\n'.join(line for line in lines if line)
    return cleaned[:limit].strip()


def _parse_datetime(value: str | int | float | None) -> datetime:
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(float(value), tz=dt_timezone.utc)
        except (ValueError, OSError):
            return timezone.now()
    if not value:
        return timezone.now()
    text = str(value).strip()
    for candidate in (text, text.replace('Z', '+00:00')):
        try:
            parsed = datetime.fromisoformat(candidate)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt_timezone.utc)
            return parsed
        except ValueError:
            continue
    try:
        parsed = parsedate_to_datetime(text)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt_timezone.utc)
        return parsed
    except (TypeError, ValueError):
        return timezone.now()


def _fetch_json(url: str, headers: dict[str, str] | None = None) -> dict | list:
    req_headers = {'User-Agent': USER_AGENT, 'Accept': 'application/json'}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
        return json.loads(resp.read().decode('utf-8', errors='replace'))


def _fetch_xml(url: str) -> ET.Element:
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': 'application/rss+xml, application/xml, text/xml'})
    with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
        return ET.fromstring(resp.read())


def _map_job_type(raw: str | None) -> str:
    text = (raw or '').lower()
    if 'intern' in text:
        return Job.TYPE_INTERNSHIP
    if 'part' in text:
        return Job.TYPE_PART_TIME
    if 'contract' in text or 'freelance' in text:
        return Job.TYPE_CONTRACT
    return Job.TYPE_FULL_TIME


def _map_experience(title: str, tags: list[str] | None = None) -> str:
    combined = f"{title} {' '.join(tags or [])}".lower()
    if any(k in combined for k in ('principal', 'staff', 'lead', 'head ', 'director', 'vp ')):
        return Job.EXP_LEAD
    if any(k in combined for k in ('senior', 'sr.', 'sr ', 'iii')):
        return Job.EXP_SENIOR
    if any(k in combined for k in ('intern', 'junior', 'jr.', 'jr ', 'entry', 'graduate', 'fresher')):
        return Job.EXP_ENTRY
    return Job.EXP_MID


def _map_category(title: str, location: str, country: str, tags: list[str] | None = None, default_category: str = Job.CATEGORY_FOREIGN) -> str:
    combined = f"{title} {location} {country} {' '.join(tags or [])}".lower()
    if any(k in combined for k in ('government', 'public sector', 'civil service', 'federal', 'ministry', 'municipal', 'psu', 'upsc', 'ssc', 'recruitment')):
        return Job.CATEGORY_GOVERNMENT
    if 'india' in country.lower() or any(city in location.lower() for city in ('bengaluru', 'bangalore', 'mumbai', 'delhi', 'hyderabad', 'chennai', 'pune', 'kolkata', 'noida', 'gurugram')):
        return Job.CATEGORY_PRIVATE
    return default_category


def _split_location(raw_location: str | None, default_country: str = 'Remote') -> tuple[str, str]:
    text = (raw_location or '').strip()
    if not text:
        return ('Remote', default_country)
    parts = [p.strip() for p in text.split(',') if p.strip()]
    if len(parts) == 1:
        val = parts[0]
        if val.lower() in ('remote', 'worldwide', 'anywhere', 'global'):
            return ('Remote', 'Global')
        return (val[:120], default_country)
    return (parts[0][:120], parts[-1][:120])


def _fetch_remotive(search: str = '') -> list[dict]:
    params = {'limit': 25}
    if search:
        params['search'] = search
    url = f"https://remotive.com/api/remote-jobs?{urllib.parse.urlencode(params)}"
    payload = _fetch_json(url)
    items = []
    for raw in (payload.get('jobs') or [])[:25]:
        title = (raw.get('title') or '').strip()
        company = (raw.get('company_name') or '').strip()
        app_url = (raw.get('url') or '').strip()
        if not title or not company or not app_url:
            continue
        loc_raw = raw.get('candidate_required_location') or 'Worldwide'
        city, country = _split_location(loc_raw, 'Global')
        tags = [str(t).strip() for t in (raw.get('tags') or []) if str(t).strip()]
        default_cat = Job.CATEGORY_PRIVATE if 'worldwide' in loc_raw.lower() or 'anywhere' in loc_raw.lower() else Job.CATEGORY_FOREIGN
        items.append({
            'title': title[:200],
            'company_name_override': company[:200],
            'category': _map_category(title, city, country, tags, default_category=default_cat),
            'job_type': _map_job_type(raw.get('job_type')),
            'experience_level': _map_experience(title, tags),
            'industry': (raw.get('category') or 'Technology')[:150],
            'city': city,
            'country': country,
            'salary_min': None,
            'salary_max': None,
            'salary_currency': 'USD',
            'description': _clean_html(raw.get('description')) or f'{title} at {company}.',
            'qualifications': f"Location requirement: {loc_raw}"[:1000],
            'application_url': app_url[:500],
            'source_name': 'Remotive Live',
            'skills': tags[:6],
            'created_at': _parse_datetime(raw.get('publication_date')),
        })
    return items


def _fetch_arbeitnow(search: str = '') -> list[dict]:
    payload = _fetch_json('https://www.arbeitnow.com/api/job-board-api')
    needle = search.lower().strip()
    items = []
    for raw in payload.get('data') or []:
        title = (raw.get('title') or '').strip()
        company = (raw.get('company_name') or '').strip()
        app_url = (raw.get('url') or '').strip()
        if not title or not company or not app_url:
            continue
        tags = [str(t).strip() for t in (raw.get('tags') or []) if str(t).strip()]
        if needle and needle not in title.lower() and needle not in company.lower() and not any(needle in t.lower() for t in tags):
            continue
        loc_raw = raw.get('location') or ('Remote' if raw.get('remote') else 'Germany')
        city, country = _split_location(loc_raw, 'Germany' if not raw.get('remote') else 'Global')
        items.append({
            'title': title[:200],
            'company_name_override': company[:200],
            'category': _map_category(title, city, country, tags, default_category=Job.CATEGORY_FOREIGN),
            'job_type': _map_job_type(' '.join(raw.get('job_types') or [])),
            'experience_level': _map_experience(title, tags),
            'industry': (tags[0] if tags else 'Software & Engineering')[:150],
            'city': city,
            'country': country,
            'salary_min': None,
            'salary_max': None,
            'salary_currency': 'EUR',
            'description': _clean_html(raw.get('description')) or f'{title} at {company}.',
            'qualifications': ', '.join(raw.get('job_types') or [])[:1000],
            'application_url': app_url[:500],
            'source_name': 'Arbeitnow Live',
            'skills': tags[:6],
            'created_at': _parse_datetime(raw.get('created_at')),
        })
        if len(items) >= 25:
            break
    return items


def _fetch_jobicy(search: str = '') -> list[dict]:
    params = {'count': 25}
    if search:
        params['tag'] = search
    url = f"https://jobicy.com/api/v2/remote-jobs?{urllib.parse.urlencode(params)}"
    payload = _fetch_json(url)
    items = []
    for raw in (payload.get('jobs') or [])[:25]:
        title = html.unescape((raw.get('jobTitle') or '').strip())
        company = html.unescape((raw.get('companyName') or '').strip())
        app_url = (raw.get('url') or '').strip()
        if not title or not company or not app_url:
            continue
        geo = (raw.get('jobGeo') or 'Anywhere').strip()
        city, country = _split_location(geo, 'Global')
        industry_list = raw.get('jobIndustry') or []
        industry = html.unescape(industry_list[0]) if isinstance(industry_list, list) and industry_list else 'Technology'
        job_type_list = raw.get('jobType') or []
        job_type_str = ' '.join(job_type_list) if isinstance(job_type_list, list) else str(job_type_list)
        salary_min = raw.get('annualSalaryMin')
        salary_max = raw.get('annualSalaryMax')
        try:
            salary_min = int(salary_min) if salary_min else None
        except (TypeError, ValueError):
            salary_min = None
        try:
            salary_max = int(salary_max) if salary_max else None
        except (TypeError, ValueError):
            salary_max = None
        items.append({
            'title': title[:200],
            'company_name_override': company[:200],
            'category': _map_category(title, city, country, [industry], default_category=Job.CATEGORY_FOREIGN),
            'job_type': _map_job_type(job_type_str),
            'experience_level': _map_experience(f"{title} {raw.get('jobLevel', '')}"),
            'industry': industry[:150],
            'city': city,
            'country': country,
            'salary_min': salary_min,
            'salary_max': salary_max,
            'salary_currency': (raw.get('salaryCurrency') or 'USD')[:10],
            'description': _clean_html(raw.get('jobDescription') or raw.get('jobExcerpt')) or f'{title} at {company}.',
            'qualifications': _clean_html(raw.get('jobExcerpt'), limit=1000),
            'application_url': app_url[:500],
            'source_name': 'Jobicy Live',
            'skills': [industry] if industry else [],
            'created_at': _parse_datetime(raw.get('pubDate')),
        })
    return items


def _fetch_remoteok(search: str = '') -> list[dict]:
    payload = _fetch_json('https://remoteok.com/api')
    needle = search.lower().strip()
    items = []
    for raw in payload[1:] if isinstance(payload, list) and len(payload) > 1 else []:
        title = html.unescape((raw.get('position') or '').strip())
        company = html.unescape((raw.get('company') or '').strip())
        app_url = (raw.get('apply_url') or raw.get('url') or '').strip()
        if not title or not company or not app_url:
            continue
        tags = [str(t).strip() for t in (raw.get('tags') or []) if str(t).strip()]
        if needle and needle not in title.lower() and needle not in company.lower() and not any(needle in t.lower() for t in tags):
            continue
        loc_raw = (raw.get('location') or 'Worldwide').strip()
        city, country = _split_location(loc_raw, 'Global')
        items.append({
            'title': title[:200],
            'company_name_override': company[:200],
            'category': _map_category(title, city, country, tags, default_category=Job.CATEGORY_PRIVATE),
            'job_type': Job.TYPE_FULL_TIME,
            'experience_level': _map_experience(title, tags),
            'industry': (tags[0] if tags else 'Technology')[:150],
            'city': city,
            'country': country,
            'salary_min': raw.get('salary_min') or None,
            'salary_max': raw.get('salary_max') or None,
            'salary_currency': 'USD',
            'description': _clean_html(raw.get('description')) or f'{title} at {company}.',
            'qualifications': f"Location: {loc_raw}"[:1000],
            'application_url': app_url[:500],
            'source_name': 'RemoteOK Live',
            'skills': tags[:6],
            'created_at': _parse_datetime(raw.get('date') or raw.get('epoch')),
        })
        if len(items) >= 25:
            break
    return items


def _fetch_himalayas(search: str = '') -> list[dict]:
    payload = _fetch_json('https://himalayas.app/jobs/api?limit=25')
    needle = search.lower().strip()
    items = []
    for raw in payload.get('jobs') or []:
        title = (raw.get('title') or '').strip()
        company = (raw.get('companyName') or '').strip()
        app_url = (raw.get('applicationLink') or raw.get('guid') or '').strip()
        if not title or not company or not app_url:
            continue
        cats = [str(c).strip() for c in (raw.get('categories') or []) if str(c).strip()]
        if needle and needle not in title.lower() and needle not in company.lower() and not any(needle in c.lower() for c in cats):
            continue
        loc_list = raw.get('locationRestrictions') or []
        loc_raw = ', '.join(loc_list) if loc_list else 'Worldwide'
        city, country = _split_location(loc_raw, 'Global')
        items.append({
            'title': title[:200],
            'company_name_override': company[:200],
            'category': _map_category(title, city, country, cats, default_category=Job.CATEGORY_PRIVATE),
            'job_type': _map_job_type(raw.get('employmentType')),
            'experience_level': _map_experience(f"{title} {' '.join(raw.get('seniority') or [])}"),
            'industry': (cats[0] if cats else 'Technology')[:150],
            'city': city,
            'country': country,
            'salary_min': raw.get('minSalary') or None,
            'salary_max': raw.get('maxSalary') or None,
            'salary_currency': (raw.get('currency') or 'USD')[:10],
            'description': _clean_html(raw.get('description') or raw.get('excerpt')) or f'{title} at {company}.',
            'qualifications': _clean_html(raw.get('excerpt'), limit=1000),
            'application_url': app_url[:500],
            'source_name': 'Himalayas Live',
            'skills': cats[:6],
            'created_at': _parse_datetime(raw.get('pubDate')),
        })
        if len(items) >= 25:
            break
    return items


def _fetch_rss_government(url: str, source_name: str, search: str = '') -> list[dict]:
    root = _fetch_xml(url)
    needle = search.lower().strip()
    items = []
    for node in root.findall('.//item'):
        title = html.unescape((node.findtext('title') or '').strip())
        link = (node.findtext('link') or '').strip()
        if not title or not link:
            continue
        desc = _clean_html(node.findtext('description'))
        if needle and needle not in title.lower() and needle not in desc.lower():
            continue
        cats = [html.unescape((c.text or '').strip()) for c in node.findall('category') if (c.text or '').strip()]
        company = title.split('Recruitment')[0].split('Notification')[0].strip(' -–—:')[:120] or 'Public Sector Board'
        items.append({
            'title': title[:200],
            'company_name_override': company[:200],
            'category': Job.CATEGORY_GOVERNMENT,
            'job_type': Job.TYPE_FULL_TIME,
            'experience_level': _map_experience(title, cats),
            'industry': (cats[0] if cats else 'Public Service')[:150],
            'city': 'India',
            'country': 'India',
            'salary_min': None,
            'salary_max': None,
            'salary_currency': 'INR',
            'description': desc or title,
            'qualifications': (cats[0] if cats else 'Check official notification for eligibility')[:1000],
            'application_url': link[:500],
            'source_name': source_name,
            'skills': cats[:5],
            'created_at': _parse_datetime(node.findtext('pubDate')),
        })
        if len(items) >= 20:
            break
    return items


def _fetch_freejobalert(search: str = '') -> list[dict]:
    return _fetch_rss_government('https://www.freejobalert.com/feed/', 'FreeJobAlert Live', search=search)


def _fetch_indgovtjobs(search: str = '') -> list[dict]:
    return _fetch_rss_government('https://www.indgovtjobs.in/feeds/posts/default?alt=rss', 'IndGovtJobs Live', search=search)


def _fetch_jsearch(search: str = '') -> list[dict]:
    api_key = os.getenv('JSEARCH_API_KEY', '').strip()
    if not api_key:
        return []
    query = search.strip() or 'software engineer'
    url = f"https://jsearch.p.rapidapi.com/search?{urllib.parse.urlencode({'query': query, 'page': '1', 'num_pages': '1'})}"
    payload = _fetch_json(
        url,
        headers={
            'X-RapidAPI-Key': api_key,
            'X-RapidAPI-Host': 'jsearch.p.rapidapi.com',
        },
    )
    items = []
    for raw in (payload.get('data') or [])[:20]:
        title = (raw.get('job_title') or '').strip()
        company = (raw.get('employer_name') or '').strip()
        app_url = (raw.get('job_apply_link') or raw.get('job_google_link') or '').strip()
        if not title or not company or not app_url:
            continue
        city = (raw.get('job_city') or ('Remote' if raw.get('job_is_remote') else '')).strip()[:120]
        country = (raw.get('job_country') or 'Global').strip()[:120]
        items.append({
            'title': title[:200],
            'company_name_override': company[:200],
            'category': _map_category(title, city, country),
            'job_type': _map_job_type(raw.get('job_employment_type')),
            'experience_level': _map_experience(title),
            'industry': (raw.get('employer_company_type') or 'Technology')[:150],
            'city': city or 'Remote',
            'country': country,
            'salary_min': raw.get('job_min_salary'),
            'salary_max': raw.get('job_max_salary'),
            'salary_currency': (raw.get('job_salary_currency') or 'USD')[:10],
            'description': _clean_html(raw.get('job_description')) or f'{title} at {company}.',
            'qualifications': '',
            'application_url': app_url[:500],
            'source_name': 'JSearch Live',
            'skills': [s for s in (raw.get('job_required_skills') or []) if s][:6],
            'created_at': _parse_datetime(raw.get('job_posted_at_datetime_utc')),
        })
    return items


def sync_live_jobs(search: str = '', force: bool = False) -> dict:
    """Fetch real-time jobs from external job servers and upsert them into the database."""
    now_ts = time.time()
    if not force and _sync_state['last_synced_ts'] and (now_ts - _sync_state['last_synced_ts']) < AUTO_SYNC_TTL_SECONDS:
        return {
            **_sync_state['last_summary'],
            'cached': True,
            'last_synced_at': _sync_state['last_synced_at'],
        }

    with _sync_lock:
        now_ts = time.time()
        if not force and _sync_state['last_synced_ts'] and (now_ts - _sync_state['last_synced_ts']) < AUTO_SYNC_TTL_SECONDS:
            return {
                **_sync_state['last_summary'],
                'cached': True,
                'last_synced_at': _sync_state['last_synced_at'],
            }

        _sync_state['in_progress'] = True
        try:
            providers = {
                'remotive': _fetch_remotive,
                'arbeitnow': _fetch_arbeitnow,
                'jobicy': _fetch_jobicy,
                'remoteok': _fetch_remoteok,
                'himalayas': _fetch_himalayas,
                'freejobalert': _fetch_freejobalert,
                'indgovtjobs': _fetch_indgovtjobs,
                'jsearch': _fetch_jsearch,
            }
            collected: list[dict] = []
            source_status: dict[str, dict] = {}

            with ThreadPoolExecutor(max_workers=6) as executor:
                future_map = {executor.submit(fn, search): name for name, fn in providers.items()}
                for future in as_completed(future_map):
                    name = future_map[future]
                    try:
                        rows = future.result()
                        collected.extend(rows)
                        source_status[name] = {'ok': True, 'count': len(rows)}
                    except (urllib.error.URLError, ET.ParseError, TimeoutError, ValueError, OSError) as exc:
                        source_status[name] = {'ok': False, 'count': 0, 'error': str(exc)[:180]}

            created_count = 0
            updated_count = 0

            with transaction.atomic():
                skill_cache: dict[str, Skill] = {}
                for item in collected:
                    skill_names = item.pop('skills', [])
                    app_url = item['application_url']
                    existing = Job.objects.filter(application_url=app_url).first()
                    if existing is None:
                        existing = Job.objects.filter(
                            title=item['title'],
                            company_name_override=item['company_name_override'],
                            source_name=item['source_name'],
                        ).first()

                    if existing is None:
                        job = Job.objects.create(**item, is_active=True)
                        created_count += 1
                    else:
                        for field in (
                            'title',
                            'company_name_override',
                            'category',
                            'job_type',
                            'experience_level',
                            'industry',
                            'city',
                            'country',
                            'salary_min',
                            'salary_max',
                            'salary_currency',
                            'description',
                            'qualifications',
                            'source_name',
                        ):
                            setattr(existing, field, item[field])
                        existing.is_active = True
                        existing.save()
                        job = existing
                        updated_count += 1

                    if skill_names:
                        skill_objs = []
                        for raw_skill in skill_names:
                            name = str(raw_skill).strip()[:80]
                            if not name:
                                continue
                            key = name.lower()
                            if key not in skill_cache:
                                obj, _ = Skill.objects.get_or_create(name=name)
                                skill_cache[key] = obj
                            skill_objs.append(skill_cache[key])
                        if skill_objs:
                            job.skills.add(*skill_objs)

            synced_at = timezone.now().isoformat()
            summary = {
                'fetched': len(collected),
                'created': created_count,
                'updated': updated_count,
                'sources': source_status,
                'cached': False,
                'last_synced_at': synced_at,
            }
            _sync_state['last_synced_at'] = synced_at
            _sync_state['last_synced_ts'] = time.time()
            _sync_state['sources'] = source_status
            _sync_state['last_summary'] = {
                'fetched': len(collected),
                'created': created_count,
                'updated': updated_count,
                'sources': source_status,
            }
            return summary
        finally:
            _sync_state['in_progress'] = False


def get_live_status() -> dict:
    total_active = Job.objects.filter(is_active=True, source_name__endswith='Live').count()
    return {
        'connected': True,
        'in_progress': _sync_state['in_progress'],
        'last_synced_at': _sync_state['last_synced_at'],
        'total_active_jobs': total_active,
        'live_jobs_count': total_active,
        'sources': _sync_state['sources'],
        'last_summary': _sync_state['last_summary'],
    }


_auto_sync_started = False


def start_auto_sync_loop(interval_seconds: int = AUTO_SYNC_TTL_SECONDS) -> None:
    """Keep live job data continuously updated in a background daemon thread."""
    global _auto_sync_started
    if _auto_sync_started:
        return
    _auto_sync_started = True

    def _runner():
        while True:
            try:
                sync_live_jobs(force=True)
            except Exception:
                pass
            time.sleep(max(60, interval_seconds))

    threading.Thread(target=_runner, name='theadal-live-jobs-sync', daemon=True).start()
