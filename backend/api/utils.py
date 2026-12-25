import os
import re
import secrets
from datetime import timedelta
from urllib.parse import urlparse

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

ALLOWED_RESUME_EXTENSIONS = {'.pdf', '.doc', '.docx'}
MAX_RESUME_BYTES = 10 * 1024 * 1024
ALLOWED_PHOTO_TYPES = {'image/jpeg', 'image/png', 'image/webp'}
ALLOWED_PHOTO_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp'}
MAX_PHOTO_BYTES = 5 * 1024 * 1024

STOP_WORDS = {
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'will',
    'are', 'you', 'our', 'who', 'can', 'into', 'across', 'role', 'team',
    'work', 'years', 'experience', 'using', 'strong', 'skills', 'about',
}


def normalize_url(value: str | None) -> str:
    raw = str(value or '').strip()
    if not raw:
        return ''
    if re.match(r'^https?://', raw, re.IGNORECASE):
        candidate = raw
    elif re.match(r'^[a-z][a-z\d+.-]*:', raw, re.IGNORECASE) and not re.match(r'^[^/:?#]+:\d+(?:[/?#]|$)', raw):
        return ''
    else:
        candidate = f'https://{raw}'
    parsed = urlparse(candidate)
    if parsed.scheme.lower() in {'http', 'https'} and parsed.netloc:
        return candidate
    return ''


def generate_otp_code() -> str:
    return f'{secrets.randbelow(1_000_000):06d}'


def issue_email_otp(user) -> tuple[str, str]:
    from .models import EmailOTP

    EmailOTP.objects.filter(user=user, is_used=False).update(is_used=True)
    code = generate_otp_code()
    EmailOTP.objects.create(
        user=user,
        code=code,
        expires_at=timezone.now() + timedelta(minutes=15),
    )
    send_mail(
        subject='Your Theadal verification code',
        message=(
            f'Hi {user.first_name or "there"},\n\n'
            f'Your 6-digit Theadal verification code is: {code}\n'
            'It expires in 15 minutes.\n\n'
            'If you did not request this code, you can ignore this email.'
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=False,
    )
    return code, 'OTP sent'


def validate_resume_upload(uploaded_file) -> str | None:
    ext = os.path.splitext(uploaded_file.name or '')[1].lower()
    if ext not in ALLOWED_RESUME_EXTENSIONS:
        return 'Upload a PDF, DOC, or DOCX resume file.'
    if uploaded_file.size > MAX_RESUME_BYTES:
        return 'Resume files must be 10 MB or smaller.'
    return None


def validate_photo_upload(uploaded_file) -> str | None:
    ext = os.path.splitext(uploaded_file.name or '')[1].lower()
    content_type = getattr(uploaded_file, 'content_type', '') or ''
    if content_type and content_type not in ALLOWED_PHOTO_TYPES:
        return 'Choose a JPG, PNG, or WebP profile photo.'
    if ext not in ALLOWED_PHOTO_EXTENSIONS:
        return 'Choose a JPG, PNG, or WebP profile photo.'
    if uploaded_file.size > MAX_PHOTO_BYTES:
        return 'Profile photos must be 5 MB or smaller.'
    return None


def _tokenize(text: str) -> set[str]:
    words = re.findall(r'[a-zA-Z0-9+#.]{2,}', (text or '').lower())
    return {w for w in words if w not in STOP_WORDS}


def compute_job_match(profile, job) -> dict:
    """Compute a transparent skill, keyword, experience, and location match score."""
    profile_skills = {s.name.strip().lower(): s.name for s in profile.skills.all()}
    job_skills = list(job.skills.all())
    job_skill_map = {s.name.strip().lower(): s.name for s in job_skills}

    matched_skills = [
        name for key, name in job_skill_map.items() if key in profile_skills
    ]
    missing_skills = [
        name for key, name in job_skill_map.items() if key not in profile_skills
    ]

    reasons: list[str] = []
    score = 0.0

    # 1. Skill overlap (up to 55 points)
    if job_skill_map:
        skill_ratio = len(matched_skills) / len(job_skill_map)
        score += skill_ratio * 55
        if matched_skills:
            sample = ', '.join(matched_skills[:4])
            reasons.append(f'Matches {len(matched_skills)} of {len(job_skill_map)} skills: {sample}')
        elif profile_skills and missing_skills:
            reasons.append(f'Build skills like {", ".join(missing_skills[:2])} to lift your match')
    elif profile_skills:
        score += 22

    # 2. Headline / summary / experience keyword alignment (up to 20 points)
    exp_titles = ' '.join(exp.title for exp in profile.experience.all())
    edu_fields = ' '.join(f'{edu.qualification} {edu.field_of_study}' for edu in profile.education.all())
    profile_text = f'{profile.headline} {profile.summary} {exp_titles} {edu_fields}'
    job_text = f'{job.title} {job.industry} {job.qualifications} {job.description[:400]}'
    p_tokens = _tokenize(profile_text)
    j_tokens = _tokenize(job_text)
    title_tokens = _tokenize(job.title)
    if p_tokens and j_tokens:
        title_hits = len(p_tokens & title_tokens)
        body_hits = len(p_tokens & j_tokens)
        kw_score = min(12, title_hits * 6) + min(8, body_hits * 1.2)
        score += kw_score
        if title_hits > 0:
            reasons.append(f'Aligns closely with your background for {job.title}')

    # 3. Experience level fit (up to 15 points)
    years = float(profile.years_experience or 0)
    level_ranges = {
        'entry': (0, 2.5),
        'mid': (2, 6),
        'senior': (4.5, 12),
        'lead': (7, 40),
    }
    low, high = level_ranges.get(job.experience_level, (0, 40))
    if low <= years <= high:
        score += 15
        exp_label = dict(job.EXPERIENCE_CHOICES).get(job.experience_level, job.experience_level)
        reasons.append(f'Fits your {years:g} yr experience ({exp_label.lower()})')
    elif years > high:
        score += 10
    elif low - years <= 1.5:
        score += 9
    else:
        score += 4

    # 4. Location match (up to 10 points)
    p_city = (profile.city or '').strip().lower()
    p_country = (profile.country or '').strip().lower()
    j_city = (job.city or '').strip().lower()
    j_country = (job.country or '').strip().lower()
    if j_city == 'remote' or 'remote' in j_city:
        score += 10
        reasons.append('Remote-friendly opportunity')
    elif p_city and j_city and p_city == j_city:
        score += 10
        reasons.append(f'Located in your city: {job.city}')
    elif p_country and j_country and p_country == j_country:
        score += 7
        reasons.append(f'Located in {job.country}')
    elif job.category == 'foreign':
        score += 4
        reasons.append(f'International option in {job.country}')

    if missing_skills and len(reasons) < 4:
        reasons.append(f'Strengthen with: {", ".join(missing_skills[:2])}')

    final_score = max(18, min(98, round(score)))
    if not reasons:
        reasons.append('Relevant active opportunity based on your career space')

    return {
        'score': final_score,
        'reasons': reasons[:4],
        'matched_skills': matched_skills,
        'missing_skills': missing_skills[:5],
    }
