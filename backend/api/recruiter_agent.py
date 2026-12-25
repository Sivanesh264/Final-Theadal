"""Advanced Gemini-powered Recruiter AI Agent with function calling, live filtering,
candidate ranking, comparison, deep structured screening, outreach drafting,
human-in-the-loop safe actions, and English/Tanglish/Tamil language support.
"""

from __future__ import annotations

import json
import re
from datetime import timedelta
from urllib.parse import urlencode

from django.db.models import Count, Q
from django.utils import timezone

from .gemini import (
    GeminiAPIError,
    call_gemini_json,
    get_gemini_model,
    is_gemini_configured,
    run_gemini_tool_agent,
)
from .models import Application, Company, Job
from .serializers import EmployerApplicationSerializer, EmployerJobSerializer
from .utils import compute_job_match

ALLOWED_EMPLOYER_STATUSES = {
    Application.STATUS_UNDER_REVIEW,
    Application.STATUS_SHORTLISTED,
    Application.STATUS_INTERVIEW,
    Application.STATUS_SELECTED,
    Application.STATUS_REJECTED,
}

STATUS_LABELS = dict(Application.STATUS_CHOICES)
CATEGORY_LABELS = {Job.CATEGORY_PRIVATE: 'Private sector', Job.CATEGORY_FOREIGN: 'International'}
TYPE_LABELS = dict(Job.JOB_TYPE_CHOICES)
EXP_LABELS = dict(Job.EXPERIENCE_CHOICES)

# Common English + Tanglish keyword helpers for language detection & local fallback
TANGLISH_MARKERS = re.compile(
    r'\b(iruka|iruku|irukura|irukkura|kaattu|kaatu|kattu|pannu|pannungga|pannung|venum|sollu|'
    r'yaaru|yar|epdi|enna|mothu|paka|la\b|oda\b|mattum|lam\b|therinja|theriyum|kudunga|kudu|'
    r'anuppu|anuppunga|paaru|paarunga|edhu|ethu|evlo|athan|inth|antha|ippo|nalla|mudiyuma|'
    r'illai|illa|vaanga|konjam)\b',
    re.IGNORECASE,
)


def detect_language(text: str) -> str:
    if re.search(r'[\u0B80-\u0BFF]', text or ''):
        return 'ta'
    if TANGLISH_MARKERS.search(text or ''):
        return 'tanglish'
    return 'en'


def _parse_bool(value) -> bool | None:
    if isinstance(value, bool):
        return value
    raw = str(value or '').strip().lower()
    if raw in {'true', '1', 'yes', 'active', 'open', 'published'}:
        return True
    if raw in {'false', '0', 'no', 'closed', 'inactive', 'archived'}:
        return False
    return None


def _clean_skill_list(raw) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, str):
        items = [part.strip() for part in raw.split(',')]
    elif isinstance(raw, list):
        items = [str(part or '').strip() for part in raw]
    else:
        return []
    return [item for item in items if item]


def _format_filter_chips(target: str, params: dict) -> list[str]:
    chips: list[str] = []
    if target == 'jobs':
        if params.get('is_active') == 'true':
            chips.append('Status: Active')
        elif params.get('is_active') == 'false':
            chips.append('Status: Closed')
        if params.get('category'):
            chips.append(f"Type: {CATEGORY_LABELS.get(params['category'], params['category'])}")
        if params.get('job_type'):
            chips.append(f"Schedule: {TYPE_LABELS.get(params['job_type'], params['job_type'])}")
        if params.get('experience_level'):
            chips.append(f"Level: {EXP_LABELS.get(params['experience_level'], params['experience_level'])}")
        if params.get('location'):
            chips.append(f"Location: {params['location']}")
        if params.get('industry'):
            chips.append(f"Industry: {params['industry']}")
        if params.get('skills'):
            chips.append(f"Skills: {params['skills']}")
        if params.get('min_salary'):
            chips.append(f"Min salary: {params['min_salary']}")
        if params.get('max_salary'):
            chips.append(f"Max salary: {params['max_salary']}")
        if params.get('has_applicants') == 'false':
            chips.append('No applicants yet')
        elif params.get('has_applicants') == 'true':
            chips.append('Has applicants')
        if params.get('min_applicants'):
            chips.append(f"Min applicants: {params['min_applicants']}")
        if params.get('deadline_within_days'):
            chips.append(f"Closing in {params['deadline_within_days']} days")
        if params.get('search'):
            chips.append(f"Search: {params['search']}")
    else:
        if params.get('job_label'):
            chips.append(f"Vacancy: {params['job_label']}")
        elif params.get('job'):
            chips.append(f"Vacancy #{params['job']}")
        if params.get('status'):
            labels = [STATUS_LABELS.get(s, s) for s in str(params['status']).split(',') if s]
            if labels:
                chips.append(f"Status: {', '.join(labels)}")
        if params.get('location'):
            chips.append(f"Location: {params['location']}")
        if params.get('skills'):
            chips.append(f"Skills: {params['skills']}")
        if params.get('min_experience'):
            chips.append(f"Exp: {params['min_experience']}+ yrs")
        if params.get('max_experience'):
            chips.append(f"Exp: <= {params['max_experience']} yrs")
        if params.get('min_match'):
            chips.append(f"Match: >= {params['min_match']}%")
        if params.get('education_level'):
            chips.append(f"Education: {params['education_level']}")
        if params.get('has_resume') == 'true':
            chips.append('Has resume')
        if params.get('search'):
            chips.append(f"Search: {params['search']}")
    return chips


# ---------------------------------------------------------------------------
# Reusable Query Filtering (shared by ViewSets and AI Agent tools!)
# ---------------------------------------------------------------------------

def filter_employer_jobs_queryset(company: Company, params: dict):
    """Apply rich recruiter filters strictly scoped to a single company."""
    qs = (
        Job.objects.filter(company=company)
        .prefetch_related('skills')
        .annotate(
            applications_count_val=Count(
                'applications',
                filter=~Q(applications__status=Application.STATUS_WITHDRAWN),
            )
        )
    )

    search = str(params.get('search') or '').strip()
    if search:
        for term in [t for t in search.split() if t]:
            qs = qs.filter(
                Q(title__icontains=term)
                | Q(description__icontains=term)
                | Q(qualifications__icontains=term)
                | Q(industry__icontains=term)
                | Q(city__icontains=term)
                | Q(country__icontains=term)
                | Q(skills__name__icontains=term)
            )
        qs = qs.distinct()

    is_active = _parse_bool(params.get('is_active'))
    if is_active is not None:
        qs = qs.filter(is_active=is_active)

    category = str(params.get('category') or '').strip().lower()
    if category in (Job.CATEGORY_PRIVATE, Job.CATEGORY_FOREIGN):
        qs = qs.filter(category=category)

    job_type = str(params.get('job_type') or '').strip().lower()
    if job_type in TYPE_LABELS:
        qs = qs.filter(job_type=job_type)

    exp_level = str(params.get('experience_level') or '').strip().lower()
    if exp_level in EXP_LABELS:
        qs = qs.filter(experience_level=exp_level)

    location = str(params.get('location') or '').strip()
    if location:
        for part in [p.strip() for p in re.split(r'[,/|]', location) if p.strip()]:
            qs = qs.filter(Q(city__icontains=part) | Q(country__icontains=part))

    industry = str(params.get('industry') or '').strip()
    if industry:
        qs = qs.filter(industry__icontains=industry)

    skills = _clean_skill_list(params.get('skills'))
    if skills:
        skill_q = Q()
        for skill in skills:
            skill_q |= Q(skills__name__icontains=skill) | Q(title__icontains=skill) | Q(description__icontains=skill)
        qs = qs.filter(skill_q).distinct()

    min_salary = params.get('min_salary')
    if min_salary not in (None, ''):
        try:
            val = float(min_salary)
            qs = qs.filter(Q(salary_max__gte=val) | Q(salary_min__gte=val))
        except (TypeError, ValueError):
            pass

    max_salary = params.get('max_salary')
    if max_salary not in (None, ''):
        try:
            val = float(max_salary)
            qs = qs.filter(Q(salary_min__lte=val) | Q(salary_max__lte=val))
        except (TypeError, ValueError):
            pass

    salary_currency = str(params.get('salary_currency') or '').strip().upper()
    if salary_currency:
        qs = qs.filter(salary_currency__iexact=salary_currency)

    has_applicants = _parse_bool(params.get('has_applicants'))
    if has_applicants is True:
        qs = qs.filter(applications_count_val__gt=0)
    elif has_applicants is False:
        qs = qs.filter(applications_count_val=0)

    min_applicants = params.get('min_applicants')
    if min_applicants not in (None, ''):
        try:
            qs = qs.filter(applications_count_val__gte=int(min_applicants))
        except (TypeError, ValueError):
            pass

    deadline_days = params.get('deadline_within_days')
    if deadline_days not in (None, ''):
        try:
            days = max(1, int(deadline_days))
            today = timezone.localdate()
            qs = qs.filter(
                application_deadline__isnull=False,
                application_deadline__gte=today,
                application_deadline__lte=today + timedelta(days=days),
            )
        except (TypeError, ValueError):
            pass

    ordering = str(params.get('ordering') or '-created_at').strip()
    order_map = {
        '-created_at': ('-created_at',),
        'created_at': ('created_at',),
        '-applications_count': ('-applications_count_val', '-created_at'),
        'applications_count': ('applications_count_val', '-created_at'),
        '-salary_max': ('-salary_max', '-salary_min', '-created_at'),
        'deadline': ('application_deadline', '-created_at'),
    }
    qs = qs.order_by(*order_map.get(ordering, ('-created_at',)))
    return qs


def filter_employer_applications(company: Company, params: dict) -> list[tuple[Application, dict]]:
    """Filter and score applicants strictly scoped to a single company.

    Returns list of (application, match_dict).
    """
    qs = (
        Application.objects.filter(job__company=company)
        .select_related('job', 'job__company', 'user', 'user__profile', 'resume')
        .prefetch_related(
            'job__skills',
            'user__profile__skills',
            'user__profile__education',
            'user__profile__experience',
        )
    )

    job_param = str(params.get('job') or '').strip()
    if job_param.isdigit():
        qs = qs.filter(job_id=int(job_param))

    status_raw = params.get('status')
    if status_raw:
        if isinstance(status_raw, list):
            statuses = [str(s).strip().lower() for s in status_raw if str(s).strip()]
        else:
            statuses = [s.strip().lower() for s in str(status_raw).split(',') if s.strip()]
        valid_statuses = [s for s in statuses if s in STATUS_LABELS]
        if valid_statuses:
            qs = qs.filter(status__in=valid_statuses)

    location = str(params.get('location') or '').strip()
    if location:
        for part in [p.strip() for p in re.split(r'[,/|]', location) if p.strip()]:
            qs = qs.filter(
                Q(user__profile__city__icontains=part)
                | Q(user__profile__country__icontains=part)
            )

    min_exp = params.get('min_experience')
    if min_exp not in (None, ''):
        try:
            qs = qs.filter(user__profile__years_experience__gte=float(min_exp))
        except (TypeError, ValueError):
            pass

    max_exp = params.get('max_experience')
    if max_exp not in (None, ''):
        try:
            qs = qs.filter(user__profile__years_experience__lte=float(max_exp))
        except (TypeError, ValueError):
            pass

    education = str(params.get('education_level') or '').strip()
    if education:
        qs = qs.filter(
            Q(user__profile__education_level__icontains=education)
            | Q(user__profile__education__qualification__icontains=education)
            | Q(user__profile__education__field_of_study__icontains=education)
        ).distinct()

    has_resume = _parse_bool(params.get('has_resume'))
    if has_resume is True:
        qs = qs.filter(resume__isnull=False)
    elif has_resume is False:
        qs = qs.filter(resume__isnull=True)

    skills = _clean_skill_list(params.get('skills'))
    if skills:
        for skill in skills:
            qs = qs.filter(
                Q(user__profile__skills__name__icontains=skill)
                | Q(user__profile__headline__icontains=skill)
                | Q(user__profile__summary__icontains=skill)
                | Q(cover_letter__icontains=skill)
            )
        qs = qs.distinct()

    search = str(params.get('search') or '').strip()
    if search:
        for term in [t for t in search.split() if t]:
            qs = qs.filter(
                Q(applicant_name__icontains=term)
                | Q(user__first_name__icontains=term)
                | Q(user__last_name__icontains=term)
                | Q(user__email__icontains=term)
                | Q(user__profile__headline__icontains=term)
                | Q(user__profile__summary__icontains=term)
                | Q(user__profile__skills__name__icontains=term)
                | Q(user__profile__city__icontains=term)
                | Q(user__profile__country__icontains=term)
                | Q(cover_letter__icontains=term)
                | Q(job__title__icontains=term)
            )
        qs = qs.distinct()

    min_match_val = None
    if params.get('min_match') not in (None, ''):
        try:
            min_match_val = float(params.get('min_match'))
        except (TypeError, ValueError):
            min_match_val = None

    items: list[tuple[Application, dict]] = []
    for app in qs:
        profile = getattr(app.user, 'profile', None)
        if profile is not None:
            match = compute_job_match(profile, app.job)
        else:
            match = {
                'score': 0,
                'reasons': ['Candidate profile details are still being completed.'],
                'matched_skills': [],
                'missing_skills': [s.name for s in app.job.skills.all()][:5],
            }
        if min_match_val is not None and match['score'] < min_match_val:
            continue
        items.append((app, match))

    ordering = str(params.get('ordering') or '-applied_at').strip()
    if ordering == '-match_score':
        items.sort(key=lambda pair: (pair[1]['score'], pair[0].applied_at), reverse=True)
    elif ordering == 'match_score':
        items.sort(key=lambda pair: (pair[1]['score'], pair[0].applied_at))
    elif ordering == '-years_experience':
        items.sort(
            key=lambda pair: (
                float(pair[0].user.profile.years_experience or 0) if getattr(pair[0].user, 'profile', None) else 0,
                pair[1]['score'],
            ),
            reverse=True,
        )
    elif ordering == 'applied_at':
        items.sort(key=lambda pair: pair[0].applied_at)
    elif ordering == 'name':
        items.sort(key=lambda pair: (pair[0].applicant_name or pair[0].user.full_name).lower())
    else:
        items.sort(key=lambda pair: pair[0].applied_at, reverse=True)

    return items


# ---------------------------------------------------------------------------
# Live Insights & Smart Filter Presets (for HR / Managers)
# ---------------------------------------------------------------------------

def build_company_insights(company: Company) -> dict:
    today = timezone.localdate()
    jobs = list(
        Job.objects.filter(company=company)
        .prefetch_related('skills')
        .annotate(
            applications_count_val=Count(
                'applications',
                filter=~Q(applications__status=Application.STATUS_WITHDRAWN),
            )
        )
        .order_by('-created_at')
    )
    apps_scored = filter_employer_applications(company, {})
    active_apps = [(a, m) for a, m in apps_scored if a.status != Application.STATUS_WITHDRAWN]

    active_jobs = [j for j in jobs if j.is_active]
    closed_jobs = [j for j in jobs if not j.is_active]
    zero_app_jobs = [j for j in active_jobs if j.applications_count_val == 0]
    closing_soon = [
        j for j in active_jobs
        if j.application_deadline and today <= j.application_deadline <= today + timedelta(days=14)
    ]
    new_apps = [a for a, _ in active_apps if a.status == Application.STATUS_APPLIED]
    shortlisted = [a for a, _ in active_apps if a.status == Application.STATUS_SHORTLISTED]
    interviews = [a for a, _ in active_apps if a.status == Application.STATUS_INTERVIEW]
    high_match = [(a, m) for a, m in active_apps if m['score'] >= 70]

    # Top skills & locations across company vacancies
    skill_counts: dict[str, int] = {}
    location_counts: dict[str, int] = {}
    for job in jobs:
        for skill in job.skills.all():
            skill_counts[skill.name] = skill_counts.get(skill.name, 0) + 1
        loc = (job.city or job.country or '').strip()
        if loc:
            location_counts[loc] = location_counts.get(loc, 0) + 1

    stage_counts = {}
    for code, _label in Application.STATUS_CHOICES:
        stage_counts[code] = sum(1 for a, _ in apps_scored if a.status == code)

    avg_match = round(sum(m['score'] for _, m in active_apps) / len(active_apps)) if active_apps else 0

    vacancy_presets = [
        {'id': 'active', 'label': f'Active ({len(active_jobs)})', 'params': {'is_active': 'true'}},
        {'id': 'closed', 'label': f'Closed ({len(closed_jobs)})', 'params': {'is_active': 'false'}},
        {'id': 'zero_apps', 'label': f'No applicants ({len(zero_app_jobs)})', 'params': {'is_active': 'true', 'has_applicants': 'false'}},
        {'id': 'closing_soon', 'label': f'Closing soon ({len(closing_soon)})', 'params': {'is_active': 'true', 'deadline_within_days': '14'}},
        {'id': 'has_apps', 'label': 'With applicants', 'params': {'has_applicants': 'true', 'ordering': '-applications_count'}},
    ]
    applicant_presets = [
        {'id': 'new', 'label': f'New ({len(new_apps)})', 'params': {'status': 'applied'}},
        {'id': 'high_match', 'label': f'70%+ match ({len(high_match)})', 'params': {'min_match': '70', 'ordering': '-match_score'}},
        {'id': 'shortlisted', 'label': f'Shortlisted ({len(shortlisted)})', 'params': {'status': 'shortlisted'}},
        {'id': 'interview', 'label': f'Interviews ({len(interviews)})', 'params': {'status': 'interview_scheduled'}},
        {'id': 'with_resume', 'label': 'With resume', 'params': {'has_resume': 'true', 'ordering': '-match_score'}},
    ]

    alerts = []
    if new_apps:
        alerts.append({
            'tone': 'attention',
            'title': f'{len(new_apps)} new applicant{"s" if len(new_apps) != 1 else ""} awaiting review',
            'prompt': 'Show new unreviewed applicants ranked by match score',
        })
    if zero_app_jobs:
        alerts.append({
            'tone': 'info',
            'title': f'{len(zero_app_jobs)} active vacanc{"ies have" if len(zero_app_jobs) != 1 else "y has"} zero applicants',
            'prompt': 'Show active vacancies with no applicants yet',
        })
    if closing_soon:
        alerts.append({
            'tone': 'warning',
            'title': f'{len(closing_soon)} vacanc{"ies close" if len(closing_soon) != 1 else "y closes"} within 14 days',
            'prompt': 'Show vacancies closing within 14 days',
        })
    if high_match:
        alerts.append({
            'tone': 'success',
            'title': f'{len(high_match)} strong match candidate{"s" if len(high_match) != 1 else ""} (70%+)',
            'prompt': 'Show applicants with match score above 70%',
        })

    return {
        'company_name': company.name,
        'vacancies_total': len(jobs),
        'vacancies_active': len(active_jobs),
        'vacancies_closed': len(closed_jobs),
        'vacancies_zero_applicants': len(zero_app_jobs),
        'vacancies_closing_soon': len(closing_soon),
        'applicants_total': len(active_apps),
        'applicants_new': len(new_apps),
        'applicants_shortlisted': len(shortlisted),
        'applicants_interviews': len(interviews),
        'applicants_high_match': len(high_match),
        'average_match_score': avg_match,
        'stage_counts': stage_counts,
        'top_skills': [name for name, _ in sorted(skill_counts.items(), key=lambda x: x[1], reverse=True)[:8]],
        'top_locations': [name for name, _ in sorted(location_counts.items(), key=lambda x: x[1], reverse=True)[:6]],
        'vacancy_presets': vacancy_presets,
        'applicant_presets': applicant_presets,
        'alerts': alerts,
    }


# ---------------------------------------------------------------------------
# Gemini Function Calling Declarations
# ---------------------------------------------------------------------------

RECRUITER_TOOL_DECLARATIONS = [
    {
        'name': 'filter_vacancies',
        'description': (
            'Search and filter the recruiter company\'s own job vacancies. '
            'Always call this when the user asks to view, find, filter, sort, or count vacancies/jobs/roles.'
        ),
        'parameters': {
            'type': 'OBJECT',
            'properties': {
                'search': {'type': 'STRING', 'description': 'Keyword matching job title, description, or skills.'},
                'is_active': {'type': 'BOOLEAN', 'description': 'true for active/open vacancies, false for closed/archived.'},
                'category': {'type': 'STRING', 'description': 'private or foreign'},
                'job_type': {'type': 'STRING', 'description': 'full_time, part_time, contract, or internship'},
                'experience_level': {'type': 'STRING', 'description': 'entry, mid, senior, or lead'},
                'location': {'type': 'STRING', 'description': 'City or country name, e.g. Bengaluru, Chennai, Dubai'},
                'industry': {'type': 'STRING', 'description': 'Industry keyword'},
                'skills': {'type': 'STRING', 'description': 'Comma-separated skills, e.g. React, Python'},
                'min_salary': {'type': 'NUMBER', 'description': 'Minimum salary filter'},
                'max_salary': {'type': 'NUMBER', 'description': 'Maximum salary filter'},
                'has_applicants': {'type': 'BOOLEAN', 'description': 'true for roles with applicants, false for zero-applicant roles'},
                'min_applicants': {'type': 'INTEGER', 'description': 'Minimum applicant count'},
                'deadline_within_days': {'type': 'INTEGER', 'description': 'Vacancies closing within this many days'},
                'ordering': {
                    'type': 'STRING',
                    'description': '-created_at, created_at, -applications_count, applications_count, -salary_max, or deadline',
                },
            },
        },
    },
    {
        'name': 'filter_applicants',
        'description': (
            'Search, filter, and rank applicants who applied to the company\'s vacancies. '
            'Use for queries about candidates, applicants, skills, experience, status, resumes, or match scores.'
        ),
        'parameters': {
            'type': 'OBJECT',
            'properties': {
                'job_id': {'type': 'INTEGER', 'description': 'Specific vacancy ID if known'},
                'job_title': {'type': 'STRING', 'description': 'Vacancy title to match automatically if job_id not known'},
                'search': {'type': 'STRING', 'description': 'Candidate name, email, headline, or keyword'},
                'status': {
                    'type': 'STRING',
                    'description': 'Comma-separated statuses: applied, under_review, shortlisted, interview_scheduled, selected, rejected, withdrawn',
                },
                'location': {'type': 'STRING', 'description': 'Candidate city or country'},
                'skills': {'type': 'STRING', 'description': 'Comma-separated required candidate skills'},
                'min_experience': {'type': 'NUMBER', 'description': 'Minimum years of experience'},
                'max_experience': {'type': 'NUMBER', 'description': 'Maximum years of experience'},
                'min_match': {'type': 'NUMBER', 'description': 'Minimum skill/job match percentage (0-100)'},
                'education_level': {'type': 'STRING', 'description': 'Degree or education keyword'},
                'has_resume': {'type': 'BOOLEAN', 'description': 'true to require an uploaded/attached resume'},
                'ordering': {
                    'type': 'STRING',
                    'description': '-match_score, -years_experience, -applied_at, applied_at, or name',
                },
            },
        },
    },
    {
        'name': 'get_pipeline_analytics',
        'description': (
            'Retrieve live hiring overview metrics for the company: active/closed vacancies, '
            'zero-applicant roles, closing-soon deadlines, applicants per stage, average match score, and top skills.'
        ),
        'parameters': {'type': 'OBJECT', 'properties': {}},
    },
    {
        'name': 'rank_candidates_for_vacancy',
        'description': (
            'Rank all non-withdrawn applicants for a specific vacancy by AI skill/experience/location match score, '
            'highlighting matched and missing skills.'
        ),
        'parameters': {
            'type': 'OBJECT',
            'properties': {
                'job_id': {'type': 'INTEGER', 'description': 'Vacancy ID'},
                'job_title': {'type': 'STRING', 'description': 'Vacancy title if job_id is omitted'},
                'top_n': {'type': 'INTEGER', 'description': 'Number of top candidates to return (default 5)'},
            },
        },
    },
    {
        'name': 'compare_applicants',
        'description': (
            'Build a side-by-side comparison matrix for 2 to 5 applicants by application IDs or candidate names.'
        ),
        'parameters': {
            'type': 'OBJECT',
            'properties': {
                'application_ids': {
                    'type': 'ARRAY',
                    'items': {'type': 'INTEGER'},
                    'description': 'Application IDs to compare',
                },
                'candidate_names': {
                    'type': 'ARRAY',
                    'items': {'type': 'STRING'},
                    'description': 'Candidate names to match if IDs are not known',
                },
                'job_id': {'type': 'INTEGER', 'description': 'Optional vacancy ID to compare top applicants for'},
            },
        },
    },
    {
        'name': 'prepare_candidate_status_action',
        'description': (
            'Prepare a safe confirmation card to update one or more applicants\' hiring status '
            '(e.g., shortlist, move to under_review, reject, select). NEVER modifies the database directly; '
            'the recruiter confirms via the UI button.'
        ),
        'parameters': {
            'type': 'OBJECT',
            'properties': {
                'application_ids': {
                    'type': 'ARRAY',
                    'items': {'type': 'INTEGER'},
                    'description': 'List of application IDs to update',
                },
                'new_status': {
                    'type': 'STRING',
                    'description': 'under_review, shortlisted, interview_scheduled, selected, or rejected',
                },
                'note': {'type': 'STRING', 'description': 'Optional recruiter reason or history note'},
            },
            'required': ['application_ids', 'new_status'],
        },
    },
    {
        'name': 'prepare_vacancy_status_action',
        'description': (
            'Prepare a safe confirmation card to close (is_active=false) or republish (is_active=true) a vacancy. '
            'NEVER modifies the database directly; the recruiter confirms via the UI button.'
        ),
        'parameters': {
            'type': 'OBJECT',
            'properties': {
                'job_id': {'type': 'INTEGER', 'description': 'Vacancy ID'},
                'job_title': {'type': 'STRING', 'description': 'Vacancy title if job_id not known'},
                'is_active': {'type': 'BOOLEAN', 'description': 'false to close, true to republish'},
            },
            'required': ['is_active'],
        },
    },
    {
        'name': 'draft_recruiter_outreach',
        'description': (
            'Draft a polished recruiter message (interview invite, shortlist email, or polite rejection note) '
            'for a specific applicant.'
        ),
        'parameters': {
            'type': 'OBJECT',
            'properties': {
                'application_id': {'type': 'INTEGER', 'description': 'Applicant\'s application ID'},
                'candidate_name': {'type': 'STRING', 'description': 'Candidate name if ID not known'},
                'purpose': {
                    'type': 'STRING',
                    'description': 'shortlist, interview_invite, follow_up, or rejection',
                },
                'tone': {'type': 'STRING', 'description': 'warm, formal, or concise'},
            },
            'required': ['purpose'],
        },
    },
]


def _resolve_job(company: Company, job_id=None, job_title: str | None = None) -> Job | None:
    if job_id:
        try:
            return Job.objects.filter(company=company, pk=int(job_id)).first()
        except (TypeError, ValueError):
            pass
    if job_title:
        exact = Job.objects.filter(company=company, title__iexact=job_title.strip()).first()
        if exact:
            return exact
        return Job.objects.filter(company=company, title__icontains=job_title.strip()).first()
    return None


def _slim_job_for_llm(job_data: dict) -> dict:
    return {
        'id': job_data['id'],
        'title': job_data['title'],
        'status': 'active' if job_data['is_active'] else 'closed',
        'category': job_data['category'],
        'job_type': job_data['job_type'],
        'experience_level': job_data['experience_level'],
        'location': ', '.join(p for p in [job_data.get('city'), job_data.get('country')] if p),
        'salary': (
            f"{job_data.get('salary_min') or '?'}–{job_data.get('salary_max') or '?'} {job_data.get('salary_currency') or 'INR'}"
            if (job_data.get('salary_min') or job_data.get('salary_max')) else 'Not specified'
        ),
        'skills': job_data.get('skills', [])[:8],
        'applicants_count': job_data.get('applications_count', 0),
        'deadline': job_data.get('application_deadline'),
    }


def _slim_app_for_llm(app_data: dict) -> dict:
    cand = app_data.get('candidate') or {}
    match = app_data.get('match') or {}
    return {
        'application_id': app_data['id'],
        'job_id': app_data['job'],
        'job_title': app_data['job_title'],
        'candidate_name': cand.get('name'),
        'email': cand.get('email'),
        'headline': cand.get('headline'),
        'location': ', '.join(p for p in [cand.get('city'), cand.get('country')] if p),
        'years_experience': cand.get('years_experience'),
        'education_level': cand.get('education_level'),
        'skills': cand.get('skills', [])[:10],
        'status': app_data['status'],
        'match_score': match.get('score'),
        'matched_skills': match.get('matched_skills', []),
        'missing_skills': match.get('missing_skills', []),
        'has_resume': bool(app_data.get('resume_details')),
    }


def _build_route(target: str, params: dict) -> str:
    clean_params = {k: v for k, v in params.items() if v not in (None, '', []) and k != 'job_label'}
    base = '/employer/jobs' if target == 'jobs' else '/employer/applications'
    return f'{base}?{urlencode(clean_params)}' if clean_params else base


def _run_recruiter_tool(
    company: Company,
    request,
    fn_name: str,
    args: dict,
    state: dict,
) -> dict:
    """Execute one recruiter AI tool strictly scoped to `company` and populate UI state."""
    if fn_name == 'filter_vacancies':
        url_params = {}
        for key in (
            'search', 'category', 'job_type', 'experience_level', 'location',
            'industry', 'skills', 'min_salary', 'max_salary', 'min_applicants',
            'deadline_within_days', 'ordering',
        ):
            val = args.get(key)
            if val not in (None, ''):
                url_params[key] = str(val)
        if 'is_active' in args and args['is_active'] is not None:
            url_params['is_active'] = 'true' if _parse_bool(args['is_active']) else 'false'
        if 'has_applicants' in args and args['has_applicants'] is not None:
            url_params['has_applicants'] = 'true' if _parse_bool(args['has_applicants']) else 'false'

        qs = filter_employer_jobs_queryset(company, url_params)
        jobs_list = list(qs[:12])
        serialized = EmployerJobSerializer(jobs_list, many=True, context={'request': request}).data
        total = qs.count()

        state['vacancies'] = serialized
        state['active_filters'] = {
            'target': 'jobs',
            'params': url_params,
            'summary_chips': _format_filter_chips('jobs', url_params),
            'total_matched': total,
        }
        state['navigate_to'] = _build_route('jobs', url_params)
        return {
            'total_matched': total,
            'applied_filters': url_params,
            'vacancies': [_slim_job_for_llm(j) for j in serialized],
        }

    if fn_name == 'filter_applicants':
        url_params = {}
        resolved_job = _resolve_job(company, args.get('job_id'), args.get('job_title'))
        if resolved_job is not None:
            url_params['job'] = str(resolved_job.id)
            url_params['job_label'] = resolved_job.title
        elif args.get('job_title') and not args.get('search'):
            url_params['search'] = str(args['job_title'])

        for key in (
            'search', 'status', 'location', 'skills', 'min_experience',
            'max_experience', 'min_match', 'education_level', 'ordering',
        ):
            val = args.get(key)
            if val not in (None, ''):
                url_params[key] = str(val)
        if 'has_resume' in args and args['has_resume'] is not None:
            url_params['has_resume'] = 'true' if _parse_bool(args['has_resume']) else 'false'

        scored_pairs = filter_employer_applications(company, url_params)
        total = len(scored_pairs)
        top_pairs = scored_pairs[:12]
        match_cache = {app.id: match for app, match in top_pairs}
        serialized = EmployerApplicationSerializer(
            [app for app, _ in top_pairs],
            many=True,
            context={'request': request, 'match_cache': match_cache},
        ).data

        state['applicants'] = serialized
        state['active_filters'] = {
            'target': 'applications',
            'params': {k: v for k, v in url_params.items() if k != 'job_label'},
            'summary_chips': _format_filter_chips('applications', url_params),
            'total_matched': total,
        }
        state['navigate_to'] = _build_route('applications', url_params)
        return {
            'total_matched': total,
            'applied_filters': {k: v for k, v in url_params.items() if k != 'job_label'},
            'applicants': [_slim_app_for_llm(a) for a in serialized],
        }

    if fn_name == 'get_pipeline_analytics':
        insights = build_company_insights(company)
        state['analytics'] = insights
        return insights

    if fn_name == 'rank_candidates_for_vacancy':
        resolved_job = _resolve_job(company, args.get('job_id'), args.get('job_title'))
        params = {'ordering': '-match_score'}
        if resolved_job is not None:
            params['job'] = str(resolved_job.id)
            params['job_label'] = resolved_job.title
        try:
            top_n = max(1, min(15, int(args.get('top_n') or 5)))
        except (TypeError, ValueError):
            top_n = 5

        scored_pairs = [
            (a, m) for a, m in filter_employer_applications(company, params)
            if a.status != Application.STATUS_WITHDRAWN
        ]
        top_pairs = scored_pairs[:top_n]
        match_cache = {app.id: match for app, match in top_pairs}
        serialized = EmployerApplicationSerializer(
            [app for app, _ in top_pairs],
            many=True,
            context={'request': request, 'match_cache': match_cache},
        ).data

        state['applicants'] = serialized
        clean_params = {k: v for k, v in params.items() if k != 'job_label'}
        state['active_filters'] = {
            'target': 'applications',
            'params': clean_params,
            'summary_chips': _format_filter_chips('applications', params),
            'total_matched': len(scored_pairs),
        }
        state['navigate_to'] = _build_route('applications', params)

        ranked = []
        for idx, item in enumerate(serialized, start=1):
            score = (item.get('match') or {}).get('score', 0)
            tier = 'Strong Match' if score >= 75 else 'Good Fit' if score >= 50 else 'Partial Fit'
            slim = _slim_app_for_llm(item)
            slim['rank'] = idx
            slim['tier'] = tier
            ranked.append(slim)
        return {
            'vacancy': resolved_job.title if resolved_job else 'All company vacancies',
            'total_applicants': len(scored_pairs),
            'ranked_candidates': ranked,
        }

    if fn_name == 'compare_applicants':
        app_ids = args.get('application_ids') or []
        names = args.get('candidate_names') or []
        job_obj = _resolve_job(company, args.get('job_id'), None)
        all_pairs = filter_employer_applications(
            company,
            {'job': str(job_obj.id), 'ordering': '-match_score'} if job_obj else {'ordering': '-match_score'},
        )
        selected = []
        seen_ids = set()
        for app_id in app_ids:
            try:
                tid = int(app_id)
            except (TypeError, ValueError):
                continue
            for app, match in all_pairs:
                if app.id == tid and app.id not in seen_ids:
                    selected.append((app, match))
                    seen_ids.add(app.id)
        for name in names:
            n_lower = str(name or '').strip().lower()
            if not n_lower:
                continue
            for app, match in all_pairs:
                cand_name = (app.applicant_name or app.user.full_name).lower()
                if n_lower in cand_name and app.id not in seen_ids:
                    selected.append((app, match))
                    seen_ids.add(app.id)
                    break
        if len(selected) < 2 and len(all_pairs) >= 2:
            for app, match in all_pairs[:4]:
                if app.id not in seen_ids:
                    selected.append((app, match))
                    seen_ids.add(app.id)
        selected = selected[:5]
        match_cache = {a.id: m for a, m in selected}
        serialized = EmployerApplicationSerializer(
            [a for a, _ in selected],
            many=True,
            context={'request': request, 'match_cache': match_cache},
        ).data
        state['comparison'] = {
            'vacancy': job_obj.title if job_obj else 'Candidate comparison',
            'candidates': serialized,
        }
        return {
            'compared_count': len(serialized),
            'candidates': [_slim_app_for_llm(c) for c in serialized],
        }

    if fn_name == 'prepare_candidate_status_action':
        new_status = str(args.get('new_status') or '').strip().lower()
        if new_status not in ALLOWED_EMPLOYER_STATUSES:
            return {'error': f'Invalid status "{new_status}". Use one of: {", ".join(sorted(ALLOWED_EMPLOYER_STATUSES))}.'}
        raw_ids = args.get('application_ids') or []
        clean_ids = []
        for val in raw_ids:
            try:
                clean_ids.append(int(val))
            except (TypeError, ValueError):
                pass
        apps = list(
            Application.objects.filter(job__company=company, id__in=clean_ids)
            .exclude(status=Application.STATUS_WITHDRAWN)
            .select_related('job', 'user')
        )
        if not apps:
            return {'error': 'No matching active applications found in your company for those IDs.'}
        note = str(args.get('note') or f'Updated via Recruiter AI Agent').strip()[:280]
        action = {
            'type': 'update_application_status',
            'new_status': new_status,
            'status_label': STATUS_LABELS.get(new_status, new_status),
            'note': note,
            'application_ids': [a.id for a in apps],
            'targets': [
                {
                    'id': a.id,
                    'name': a.applicant_name or a.user.full_name,
                    'job_title': a.job.title,
                    'current_status': a.get_status_display(),
                }
                for a in apps
            ],
            'summary': f"Mark {len(apps)} candidate{'s' if len(apps) != 1 else ''} as {STATUS_LABELS.get(new_status, new_status)}",
        }
        state['pending_action'] = action
        return {'status': 'confirmation_required', 'pending_action': action}

    if fn_name == 'prepare_vacancy_status_action':
        job_obj = _resolve_job(company, args.get('job_id'), args.get('job_title'))
        if job_obj is None:
            return {'error': 'Could not find that vacancy in your company.'}
        is_active = bool(_parse_bool(args.get('is_active')))
        verb = 'Republish' if is_active else 'Close'
        action = {
            'type': 'toggle_vacancy_status',
            'job_id': job_obj.id,
            'job_title': job_obj.title,
            'is_active': is_active,
            'summary': f'{verb} vacancy "{job_obj.title}"',
        }
        state['pending_action'] = action
        return {'status': 'confirmation_required', 'pending_action': action}

    if fn_name == 'draft_recruiter_outreach':
        purpose = str(args.get('purpose') or 'shortlist').strip().lower()
        tone = str(args.get('tone') or 'warm').strip().lower()
        app_obj = None
        if args.get('application_id'):
            try:
                app_obj = (
                    Application.objects.filter(job__company=company, id=int(args['application_id']))
                    .select_related('job', 'user')
                    .first()
                )
            except (TypeError, ValueError):
                pass
        if app_obj is None and args.get('candidate_name'):
            target = str(args['candidate_name']).strip().lower()
            for candidate in Application.objects.filter(job__company=company).select_related('job', 'user'):
                if target in (candidate.applicant_name or candidate.user.full_name).lower():
                    app_obj = candidate
                    break
        if app_obj is None:
            return {'error': 'Could not find that candidate in your company pipeline.'}

        cand_name = app_obj.applicant_name or app_obj.user.full_name
        first_name = cand_name.split()[0] if cand_name else 'there'
        role = app_obj.job.title
        comp = company.name
        if purpose == 'interview_invite':
            subject = f'Interview invitation: {role} at {comp}'
            body = (
                f'Hi {first_name},\n\n'
                f'Thank you for applying for the {role} role at {comp}. Our hiring team was impressed with your profile '
                f'and would love to invite you for an interview.\n\n'
                f'Please share two or three time slots that work well for you over the next few days, and we will send a calendar invite.\n\n'
                f'Best regards,\nHiring Team · {comp}'
            )
        elif purpose == 'rejection':
            subject = f'Update on your application for {role} at {comp}'
            body = (
                f'Hi {first_name},\n\n'
                f'Thank you for taking the time to apply for {role} at {comp}. After careful review, we will not be moving forward '
                f'with your application for this opening at this time.\n\n'
                f'We appreciate your interest and wish you all the very best in your job search.\n\n'
                f'Warm regards,\nHiring Team · {comp}'
            )
        elif purpose == 'follow_up':
            subject = f'Checking in: {role} application at {comp}'
            body = (
                f'Hi {first_name},\n\n'
                f'We are currently finalizing our review for the {role} position at {comp} and wanted to confirm whether you are '
                f'still available and interested in proceeding.\n\n'
                f'Looking forward to hearing from you!\n\n'
                f'Best regards,\nHiring Team · {comp}'
            )
        else:
            subject = f'Good news! You are shortlisted for {role} at {comp}'
            body = (
                f'Hi {first_name},\n\n'
                f'We are pleased to let you know that your application for {role} at {comp} has been shortlisted by our hiring team.\n\n'
                f'We will follow up shortly with interview schedule details. Feel free to reply if you have any questions in the meantime.\n\n'
                f'Best regards,\nHiring Team · {comp}'
            )
        draft = {
            'candidate_name': cand_name,
            'candidate_email': app_obj.user.email,
            'job_title': role,
            'purpose': purpose,
            'tone': tone,
            'subject': subject,
            'body': body,
        }
        state['outreach_draft'] = draft
        return draft

    return {'error': f'Unknown tool: {fn_name}'}


def _build_spoken_reply(text: str) -> str:
    """Clean markdown/symbols for crisp Text-to-Speech playback."""
    cleaned = re.sub(r'[`*_#>\[\]]+', '', text or '')
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()
    if len(cleaned) > 420:
        cutoff = cleaned[:420].rsplit('.', 1)[0]
        cleaned = (cutoff + '.') if len(cutoff) > 80 else cleaned[:417] + '...'
    return cleaned


def _suggest_follow_ups(state: dict, lang: str) -> list[str]:
    if state.get('active_filters', {}).get('target') == 'jobs':
        if lang == 'tanglish':
            return [
                'Intha vacancies ku top candidates yaaru?',
                'Applicants illatha active roles kaattu',
                'Closing soon jobs summary sollu',
            ]
        return [
            'Rank top applicants for these roles',
            'Show active vacancies with zero applicants',
            'Give me a hiring pipeline summary',
        ]
    if state.get('applicants'):
        if lang == 'tanglish':
            return [
                'Top 2 candidates compare pannu',
                'Shortlisted candidate ku invite message draft pannu',
                'Match score 70+ candidates mattum filter pannu',
            ]
        return [
            'Compare the top 2 applicants side by side',
            'Draft an interview invite for the top match',
            'Filter only candidates with 70%+ match',
        ]
    return [
        'Show all active vacancies',
        'Show new applicants ranked by match score',
        'Give me a hiring pipeline overview',
    ]


# ---------------------------------------------------------------------------
# Smart Deterministic Fallback (when GEMINI_API_KEY is empty or unreachable)
# ---------------------------------------------------------------------------

def run_local_recruiter_fallback(company: Company, request, question: str, lang: str) -> dict:
    lower = question.lower()
    state: dict = {}
    tool_trace: list[dict] = []

    wants_analytics = bool(re.search(r'\b(summary|overview|analytics|stats?|pipeline|report|status|evlo|count)\b', lower))
    wants_applicants = bool(re.search(r'\b(applicant|candidate|applied|shortlist|resume|match|interview|rank|hire|score|yaaru|top)\b', lower))

    if wants_analytics and not re.search(r'\b(filter|show|kaattu|find|list)\b', lower):
        insights = _run_recruiter_tool(company, request, 'get_pipeline_analytics', {}, state)
        tool_trace.append({'tool': 'get_pipeline_analytics', 'args': {}, 'ok': True})
        reply = (
            f"{company.name} currently has {insights['vacancies_active']} active vacancies "
            f"({insights['vacancies_closed']} closed), {insights['applicants_total']} active applicants "
            f"({insights['applicants_new']} new, {insights['applicants_shortlisted']} shortlisted), "
            f"and an average candidate match score of {insights['average_match_score']}%."
        )
    elif wants_applicants:
        args: dict = {'ordering': '-match_score'}
        for st_word, st_code in [
            ('shortlist', 'shortlisted'),
            ('interview', 'interview_scheduled'),
            ('new', 'applied'),
            ('unreviewed', 'applied'),
            ('review', 'under_review'),
            ('select', 'selected'),
            ('reject', 'rejected'),
        ]:
            if st_word in lower:
                args['status'] = st_code
                break
        if 'resume' in lower:
            args['has_resume'] = True
        match_pct = re.search(r'(\d{2})\s*%|\b(?:above|over|min|>=?)\s*(\d{2})', lower)
        if match_pct:
            args['min_match'] = int(match_pct.group(1) or match_pct.group(2))
        exp_m = re.search(r'(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)', lower)
        if exp_m:
            args['min_experience'] = float(exp_m.group(1))
        for city in ('bengaluru', 'bangalore', 'chennai', 'hyderabad', 'mumbai', 'pune', 'delhi', 'remote', 'dubai', 'berlin', 'munich', 'singapore'):
            if city in lower:
                args['location'] = 'Bengaluru' if city == 'bangalore' else city.title()
                break
        for skill in ('react', 'python', 'django', 'sql', 'typescript', 'javascript', 'node', 'java', 'figma', 'aws', 'excel', 'tableau'):
            if skill in lower:
                args['skills'] = args.get('skills', '') + (', ' if args.get('skills') else '') + skill.title()
        res = _run_recruiter_tool(company, request, 'filter_applicants', args, state)
        tool_trace.append({'tool': 'filter_applicants', 'args': args, 'ok': True})
        count = res['total_matched']
        reply = (
            f"Filtered {count} matching applicant{'s' if count != 1 else ''} ranked by match score."
            if count else 'No applicants matched those filters yet. Try broadening your skills or status filter.'
        )
    else:
        args = {}
        if re.search(r'\b(active|open|live|published)\b', lower):
            args['is_active'] = True
        elif re.search(r'\b(closed|inactive|archived)\b', lower):
            args['is_active'] = False
        if re.search(r'\b(international|foreign|abroad|overseas)\b', lower):
            args['category'] = 'foreign'
        elif re.search(r'\b(private)\b', lower):
            args['category'] = 'private'
        for jt_word, jt_code in [('intern', 'internship'), ('contract', 'contract'), ('part time', 'part_time'), ('full time', 'full_time')]:
            if jt_word in lower:
                args['job_type'] = jt_code
                break
        for lv_word, lv_code in [('entry', 'entry'), ('fresher', 'entry'), ('junior', 'entry'), ('mid', 'mid'), ('senior', 'senior'), ('lead', 'lead')]:
            if lv_word in lower:
                args['experience_level'] = lv_code
                break
        if re.search(r'\b(zero|no|0)\s+applicants?\b|\billatha\b', lower):
            args['has_applicants'] = False
        elif re.search(r'\b(closing|deadline|expir)\b', lower):
            args['deadline_within_days'] = 14
        for city in ('bengaluru', 'bangalore', 'chennai', 'hyderabad', 'mumbai', 'pune', 'delhi', 'remote', 'dubai', 'berlin', 'munich', 'singapore'):
            if city in lower:
                args['location'] = 'Bengaluru' if city == 'bangalore' else city.title()
                break
        for skill in ('react', 'python', 'django', 'sql', 'typescript', 'javascript', 'node', 'java', 'figma', 'aws'):
            if skill in lower:
                args['skills'] = args.get('skills', '') + (', ' if args.get('skills') else '') + skill.title()
        res = _run_recruiter_tool(company, request, 'filter_vacancies', args, state)
        tool_trace.append({'tool': 'filter_vacancies', 'args': args, 'ok': True})
        count = res['total_matched']
        reply = (
            f"Found {count} matching vacanc{'ies' if count != 1 else ''} for {company.name}."
            if count else 'No vacancies matched those filters. Try clearing one filter or viewing all vacancies.'
        )

    return {
        'reply': reply,
        'spoken_reply': _build_spoken_reply(reply),
        'language': lang,
        'tool_trace': tool_trace,
        'active_filters': state.get('active_filters'),
        'navigate_to': state.get('navigate_to'),
        'vacancies': state.get('vacancies', []),
        'applicants': state.get('applicants', []),
        'comparison': state.get('comparison'),
        'analytics': state.get('analytics'),
        'pending_action': state.get('pending_action'),
        'outreach_draft': state.get('outreach_draft'),
        'follow_up_suggestions': _suggest_follow_ups(state, lang),
        'provider': 'local',
        'model': get_gemini_model(),
        'ai_powered': False,
        'configured': False,
    }


# ---------------------------------------------------------------------------
# Main Agent Entrypoint
# ---------------------------------------------------------------------------

def run_recruiter_ai_agent(
    *,
    company: Company,
    request,
    message: str,
    history: list[dict] | None = None,
    page_context: dict | None = None,
    preferred_language: str | None = None,
) -> dict:
    lang = preferred_language if preferred_language in ('en', 'ta', 'tanglish') else detect_language(message)

    if not is_gemini_configured():
        return run_local_recruiter_fallback(company, request, message, lang)

    insights = build_company_insights(company)
    jobs_snapshot = [
        {
            'id': j.id,
            'title': j.title,
            'active': j.is_active,
            'category': j.category,
            'level': j.experience_level,
            'location': ', '.join(p for p in [j.city, j.country] if p),
            'applicants': j.applications_count_val,
        }
        for j in filter_employer_jobs_queryset(company, {})[:25]
    ]

    page_info = json.dumps(page_context or {}, ensure_ascii=False)
    system_instruction = (
        'You are Theadal Recruiter AI, an advanced hiring co-pilot and voice assistant for HR teams and Hiring Managers.\n'
        'Your job is to help recruiters effortlessly filter vacancies, discover and rank top applicants, '
        'compare candidates, spot hiring bottlenecks, draft outreach messages, and prepare safe status updates.\n\n'
        'CRITICAL RULES:\n'
        '1. ALWAYS use the provided tools to inspect or filter real database records. Never guess or invent vacancies, candidates, IDs, or metrics.\n'
        '2. When a user wants to filter vacancies OR applicants (even casually via voice in English, Tamil, or Tanglish), '
        'call `filter_vacancies` or `filter_applicants` immediately so the live HR screen updates automatically!\n'
        '3. If the user asks to shortlist/reject/update a candidate or close/republish a vacancy, use '
        '`prepare_candidate_status_action` or `prepare_vacancy_status_action` so the user gets a 1-click confirmation card. Never claim the DB was already changed.\n'
        '4. Language matching: Respond naturally in the SAME language/style the recruiter used (English, Tamil script, or Tanglish). '
        'Keep replies crisp, conversational, executive-ready, and suitable for speaking aloud (2–4 concise sentences, no markdown tables or heavy symbols).\n'
        '5. Remember you strictly serve ONLY this company\'s hiring workspace.\n\n'
        f'COMPANY SNAPSHOT:\n'
        f'- Company: {company.name}\n'
        f'- Active vacancies: {insights["vacancies_active"]} (Closed: {insights["vacancies_closed"]})\n'
        f'- Active applicants: {insights["applicants_total"]} (New: {insights["applicants_new"]}, Shortlisted: {insights["applicants_shortlisted"]})\n'
        f'- Top skills across roles: {", ".join(insights["top_skills"]) or "None yet"}\n'
        f'- Vacancy list (ID/Title/Status/Location/Applicants): {json.dumps(jobs_snapshot, ensure_ascii=False)}\n'
        f'- Recruiter current screen context: {page_info}\n'
        f'- Detected language preference: {lang}'
    )

    contents: list[dict] = []
    for entry in (history or [])[-8:]:
        if not isinstance(entry, dict):
            continue
        text = str(entry.get('text') or '').strip()
        if not text:
            continue
        role = 'model' if entry.get('from') in ('assistant', 'model') else 'user'
        contents.append({'role': role, 'parts': [{'text': text[:2000]}]})
    contents.append({'role': 'user', 'parts': [{'text': message.strip()[:2000]}]})

    state: dict = {}

    def _executor(fn_name: str, fn_args: dict) -> dict:
        return _run_recruiter_tool(company, request, fn_name, fn_args, state)

    final_text, tool_trace, used_model = run_gemini_tool_agent(
        system_instruction=system_instruction,
        contents=contents,
        function_declarations=RECRUITER_TOOL_DECLARATIONS,
        tool_executor=_executor,
        max_steps=4,
        temperature=0.3,
        max_output_tokens=1400,
        timeout=25,
    )

    if not final_text:
        if state.get('applicants'):
            final_text = f"I filtered {len(state['applicants'])} matching applicants for you."
        elif state.get('vacancies'):
            final_text = f"I filtered {len(state['vacancies'])} matching vacancies for you."
        else:
            final_text = 'I checked your hiring workspace. Could you rephrase which vacancy or candidate filter you need?'

    return {
        'reply': final_text,
        'spoken_reply': _build_spoken_reply(final_text),
        'language': lang,
        'tool_trace': tool_trace,
        'active_filters': state.get('active_filters'),
        'navigate_to': state.get('navigate_to'),
        'vacancies': state.get('vacancies', []),
        'applicants': state.get('applicants', []),
        'comparison': state.get('comparison'),
        'analytics': state.get('analytics'),
        'pending_action': state.get('pending_action'),
        'outreach_draft': state.get('outreach_draft'),
        'follow_up_suggestions': _suggest_follow_ups(state, lang),
        'provider': 'gemini',
        'model': used_model,
        'ai_powered': True,
        'configured': True,
    }


# ---------------------------------------------------------------------------
# Deep Structured AI Candidate Screening Brief
# ---------------------------------------------------------------------------

SCREENING_RESPONSE_SCHEMA = {
    'type': 'OBJECT',
    'properties': {
        'fit_score': {'type': 'INTEGER'},
        'verdict': {'type': 'STRING'},
        'executive_summary': {'type': 'STRING'},
        'strengths': {'type': 'ARRAY', 'items': {'type': 'STRING'}},
        'gaps_and_risks': {'type': 'ARRAY', 'items': {'type': 'STRING'}},
        'interview_questions': {'type': 'ARRAY', 'items': {'type': 'STRING'}},
        'recommended_action': {'type': 'STRING'},
        'recommended_reason': {'type': 'STRING'},
        'spoken_brief': {'type': 'STRING'},
    },
    'required': [
        'fit_score', 'verdict', 'executive_summary', 'strengths',
        'gaps_and_risks', 'interview_questions', 'recommended_action',
        'recommended_reason', 'spoken_brief',
    ],
}


def screen_application_with_ai(application: Application, language: str = 'en') -> dict:
    """Produce a structured Gemini screening evaluation brief for HR / Hiring Managers."""
    profile = getattr(application.user, 'profile', None)
    job = application.job
    match = compute_job_match(profile, job) if profile else {
        'score': 0, 'reasons': [], 'matched_skills': [], 'missing_skills': [s.name for s in job.skills.all()][:6],
    }

    cand_payload = {
        'name': application.applicant_name or application.user.full_name,
        'headline': profile.headline if profile else '',
        'summary': profile.summary if profile else '',
        'years_experience': float(profile.years_experience or 0) if profile else 0,
        'education_level': profile.education_level if profile else '',
        'location': ', '.join(p for p in [profile.city if profile else '', profile.country if profile else ''] if p),
        'skills': [s.name for s in profile.skills.all()] if profile else [],
        'education': [
            f'{e.qualification} in {e.field_of_study} ({e.institution}, {e.end_year or ""})'
            for e in (profile.education.all()[:4] if profile else [])
        ],
        'experience': [
            f'{e.title} at {e.company} {"(Current)" if e.is_current else ""}: {e.description[:240]}'
            for e in (profile.experience.all()[:4] if profile else [])
        ],
        'cover_letter': (application.cover_letter or '')[:1200],
        'screening_answers': application.answers or [],
        'resume_title': application.resume.title if application.resume else '',
        'resume_content': (application.resume.content if application.resume else {}) or {},
        'baseline_match': match,
    }
    job_payload = {
        'title': job.title,
        'category': job.category,
        'job_type': job.job_type,
        'experience_level': job.experience_level,
        'location': ', '.join(p for p in [job.city, job.country] if p),
        'salary': f'{job.salary_min or "?"}–{job.salary_max or "?"} {job.salary_currency}',
        'required_skills': [s.name for s in job.skills.all()],
        'qualifications': (job.qualifications or '')[:800],
        'description': (job.description or '')[:1500],
    }

    if not is_gemini_configured():
        rec = 'shortlisted' if match['score'] >= 70 else 'under_review'
        return {
            'fit_score': match['score'],
            'verdict': 'Strong Match' if match['score'] >= 75 else 'Good Fit' if match['score'] >= 50 else 'Review Needed',
            'executive_summary': (
                f"{cand_payload['name']} matches {len(match['matched_skills'])} listed skills for {job.title} "
                f"with {cand_payload['years_experience']:g} years of experience."
            ),
            'strengths': match['reasons'][:3] or ['Submitted complete application for review.'],
            'gaps_and_risks': (
                [f"Missing listed skills: {', '.join(match['missing_skills'][:4])}"]
                if match['missing_skills'] else ['Verify hands-on depth during interview.']
            ),
            'interview_questions': [
                f'Walk us through a recent project where you used {match["matched_skills"][0]}.'
                if match['matched_skills'] else f'Why are you excited about the {job.title} role?',
                'What technical or process challenge are you most proud of solving?',
                'What are your joining availability and compensation expectations?',
            ],
            'recommended_action': rec,
            'recommended_reason': 'Based on rule-based skill/experience match (deeper AI analysis is not switched on).',
            'spoken_brief': f"{cand_payload['name']} scored {match['score']} percent fit for {job.title}. Recommended next step: {rec.replace('_', ' ')}.",
            'ai_powered': False,
            'model': get_gemini_model(),
        }

    lang_hint = (
        'Write executive_summary and spoken_brief in natural Tanglish (Tamil in English letters). Keep lists clear and concise.'
        if language == 'tanglish'
        else 'Write executive_summary and spoken_brief in Tamil.' if language == 'ta'
        else 'Write clearly in concise professional English.'
    )
    system_instruction = (
        'You are a senior technical recruiter & hiring committee analyst. '
        'Evaluate the candidate objectively against the vacancy requirements. '
        'Return strictly valid JSON matching the schema. '
        'recommended_action MUST be one of: under_review, shortlisted, interview_scheduled, selected, rejected. '
        f'{lang_hint}'
    )
    prompt = (
        f'VACANCY:\n{json.dumps(job_payload, ensure_ascii=False)}\n\n'
        f'CANDIDATE:\n{json.dumps(cand_payload, ensure_ascii=False)}\n\n'
        'Provide fit_score (0-100), verdict (Strong Match | Good Fit | Partial Fit | Low Fit), '
        'executive_summary (2-3 sentences), 3-4 concrete strengths, 2-3 gaps_and_risks, '
        '3-4 role-specific interview_questions, recommended_action, recommended_reason, '
        'and a 2-sentence spoken_brief for voice playback.'
    )
    parsed, used_model = call_gemini_json(
        system_instruction=system_instruction,
        prompt=prompt,
        response_schema=SCREENING_RESPONSE_SCHEMA,
        temperature=0.25,
        max_output_tokens=1400,
    )
    action = str(parsed.get('recommended_action') or 'under_review').strip().lower()
    if action not in ALLOWED_EMPLOYER_STATUSES:
        action = 'under_review'
    try:
        fit_score = max(0, min(100, int(parsed.get('fit_score', match['score']))))
    except (TypeError, ValueError):
        fit_score = match['score']

    return {
        'fit_score': fit_score,
        'verdict': str(parsed.get('verdict') or 'Good Fit'),
        'executive_summary': str(parsed.get('executive_summary') or ''),
        'strengths': [str(s) for s in (parsed.get('strengths') or [])][:5],
        'gaps_and_risks': [str(s) for s in (parsed.get('gaps_and_risks') or [])][:5],
        'interview_questions': [str(s) for s in (parsed.get('interview_questions') or [])][:5],
        'recommended_action': action,
        'recommended_reason': str(parsed.get('recommended_reason') or ''),
        'spoken_brief': _build_spoken_reply(str(parsed.get('spoken_brief') or parsed.get('executive_summary') or '')),
        'ai_powered': True,
        'model': used_model,
    }
