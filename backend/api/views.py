import json
import re
import threading
import time
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db import connection, transaction
from django.db.models import Case, Count, IntegerField, Q, Value, When
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.views import View
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.dateparse import parse_datetime
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import generics, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from .models import (
    Application,
    ApplicationHistory,
    CandidateProfile,
    CareerRoadmap,
    Company,
    EmailOTP,
    Interview,
    Job,
    MilestoneProgress,
    Notification,
    PendingEmailOTP,
    PendingRegistration,
    Resume,
    RoadmapMilestone,
    SavedJob,
    User,
    UserSettings,
)
from .live_jobs import get_live_status, sync_live_jobs
from .permissions import IsEmployer, IsJobSeeker
from .serializers import (
    ApplicationSerializer,
    CandidateProfileSerializer,
    CandidateProfileUpdateSerializer,
    CareerRoadmapSerializer,
    CompanySerializer,
    EmployerApplicationSerializer,
    EmployerJobSerializer,
    InterviewSerializer,
    JobSerializer,
    NotificationSerializer,
    ResumeSerializer,
    UserSerializer,
    UserSettingsSerializer,
)
from .gemini import (
    GeminiAPIError,
    generate_career_reply,
    get_gemini_model,
    get_gemini_tts_model,
    is_gemini_configured,
    synthesize_gemini_tts,
)
from .recruiter_agent import (
    ALLOWED_EMPLOYER_STATUSES,
    build_company_insights,
    filter_employer_applications,
    filter_employer_jobs_queryset,
    run_recruiter_ai_agent,
    screen_application_with_ai,
)
from .utils import compute_job_match, generate_otp_code, issue_email_otp, normalize_url, validate_resume_upload


def _token_payload_for_user(user: User) -> dict:
    refresh = RefreshToken.for_user(user)
    return {
        'access': str(refresh.access_token),
        'refresh': str(refresh),
        'user': UserSerializer(user).data,
    }


def _get_or_create_profile(user: User) -> CandidateProfile:
    profile, created = CandidateProfile.objects.get_or_create(
        user=user,
        defaults={
            'first_name': user.first_name,
            'last_name': user.last_name,
            'country': 'India',
        },
    )
    if created and not profile.first_name and user.first_name:
        profile.first_name = user.first_name
        profile.last_name = user.last_name
        profile.save(update_fields=['first_name', 'last_name'])
    return profile


def _get_or_create_company(user: User) -> Company:
    company, _ = Company.objects.get_or_create(
        owner=user,
        defaults={
            'name': f'{user.first_name or "My"} Company'.strip(),
            'country': 'India',
        },
    )
    return company


def _get_or_create_settings(user: User) -> UserSettings:
    user_settings, _ = UserSettings.objects.get_or_create(user=user)
    return user_settings


def _issue_pending_otp(registration: PendingRegistration) -> tuple[str, int]:
    latest = registration.otps.filter(is_used=False).order_by('-created_at').first()
    if latest:
        elapsed = (timezone.now() - latest.created_at).total_seconds()
        if elapsed < 60:
            return '', int(60 - elapsed)

    registration.otps.filter(is_used=False).update(is_used=True)
    code = generate_otp_code()
    PendingEmailOTP.objects.create(
        registration=registration,
        code=code,
        expires_at=timezone.now() + timedelta(minutes=15),
    )
    send_mail(
        subject='Your Theadal verification code',
        message=(
            f'Hi {registration.registration_data.get("first_name") or "there"},\n\n'
            f'Your 6-digit Theadal verification code is: {code}\n'
            'It expires in 15 minutes.\n\n'
            'If you did not request this code, you can ignore this email.'
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[registration.email],
        fail_silently=False,
    )
    return code, 60


class HealthView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
        return Response({'status': 'ok', 'database': 'connected'})


# ---------------------------------------------------------------------------
# Authentication & Account
# ---------------------------------------------------------------------------

class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        email = str(request.data.get('email') or '').strip().lower()
        password = str(request.data.get('password') or '')
        if not email or not password:
            return Response(
                {'detail': 'Email and password are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = authenticate(request, username=email, password=password)
        if user is None:
            return Response(
                {'detail': 'Invalid email or password.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        if not user.is_email_verified:
            return Response(
                {'detail': 'Please verify your email address with the 6-digit OTP before signing in.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        return Response(_token_payload_for_user(user))


class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        refresh_token = request.data.get('refresh')
        if refresh_token:
            try:
                token = RefreshToken(refresh_token)
                token.blacklist()
            except TokenError:
                pass
        return Response({'detail': 'Signed out successfully.'})


class RegisterView(APIView):
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        email = str(request.data.get('email') or '').strip().lower()
        password = str(request.data.get('password') or '')
        first_name = str(request.data.get('first_name') or '').strip()
        last_name = str(request.data.get('last_name') or '').strip()
        country = str(request.data.get('country') or 'India').strip() or 'India'

        if not first_name:
            return Response({'first_name': ['First name is required.']}, status=status.HTTP_400_BAD_REQUEST)
        if not email or '@' not in email:
            return Response({'email': ['Enter a valid email address.']}, status=status.HTTP_400_BAD_REQUEST)
        if len(password) < 8:
            return Response({'password': ['Password must be at least 8 characters long.']}, status=status.HTTP_400_BAD_REQUEST)
        existing = User.objects.filter(email__iexact=email).first()
        if existing:
            if existing.is_email_verified:
                return Response({'email': ['An account with this email already exists.']}, status=status.HTTP_400_BAD_REQUEST)
            _, message = issue_email_otp(existing)
            return Response({'email': existing.email, 'message': message}, status=status.HTTP_201_CREATED)

        registration, _ = PendingRegistration.objects.update_or_create(
            email=email,
            defaults={
                'password': make_password(password),
                'account_type': User.ACCOUNT_JOB_SEEKER,
                'registration_data': {
                    'first_name': first_name,
                    'last_name': last_name,
                    'country': country,
                },
            },
        )
        _issue_pending_otp(registration)
        return Response({'email': email, 'message': 'OTP sent'}, status=status.HTTP_201_CREATED)


class EmployerRegisterView(APIView):
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        email = str(request.data.get('email') or '').strip().lower()
        password = str(request.data.get('password') or '')
        first_name = str(request.data.get('first_name') or '').strip()
        last_name = str(request.data.get('last_name') or '').strip()
        company_name = str(request.data.get('company_name') or '').strip()
        website_raw = str(request.data.get('website') or '').strip()
        website = normalize_url(website_raw) if website_raw else ''

        if not first_name:
            return Response({'first_name': ['Recruiter first name is required.']}, status=status.HTTP_400_BAD_REQUEST)
        if not company_name:
            return Response({'company_name': ['Company name is required.']}, status=status.HTTP_400_BAD_REQUEST)
        if not email or '@' not in email:
            return Response({'email': ['Enter a valid work email address.']}, status=status.HTTP_400_BAD_REQUEST)
        if len(password) < 8:
            return Response({'password': ['Password must be at least 8 characters long.']}, status=status.HTTP_400_BAD_REQUEST)
        if website_raw and not website:
            return Response({'website': ['Enter a valid company website URL.']}, status=status.HTTP_400_BAD_REQUEST)
        existing = User.objects.filter(email__iexact=email).first()
        if existing:
            if existing.is_email_verified:
                return Response({'email': ['An account with this email already exists.']}, status=status.HTTP_400_BAD_REQUEST)
            _, message = issue_email_otp(existing)
            return Response({'email': existing.email, 'message': message}, status=status.HTTP_201_CREATED)

        registration, _ = PendingRegistration.objects.update_or_create(
            email=email,
            defaults={
                'password': make_password(password),
                'account_type': User.ACCOUNT_EMPLOYER,
                'registration_data': {
                    'first_name': first_name,
                    'last_name': last_name,
                    'company_name': company_name,
                    'website': website,
                    'industry': str(request.data.get('industry') or '').strip(),
                    'description': str(request.data.get('description') or '').strip(),
                    'contact_phone': str(request.data.get('contact_phone') or '').strip(),
                    'city': str(request.data.get('city') or '').strip(),
                    'country': str(request.data.get('country') or 'India').strip() or 'India',
                },
            },
        )
        _issue_pending_otp(registration)
        return Response({'email': email, 'message': 'OTP sent'}, status=status.HTTP_201_CREATED)


class VerifyOtpView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        email = str(request.data.get('email') or '').strip().lower()
        code = str(request.data.get('code') or '').strip()
        if not email or not code:
            return Response({'detail': 'Email and 6-digit code are required.'}, status=status.HTTP_400_BAD_REQUEST)

        pending = PendingRegistration.objects.filter(email__iexact=email).first()
        if pending:
            otp = pending.otps.filter(code=code, is_used=False).order_by('-created_at').first()
            if otp is None or not otp.is_valid():
                return Response({'detail': 'The verification code is invalid or has expired.'}, status=status.HTTP_400_BAD_REQUEST)

            if User.objects.filter(email__iexact=email).exists():
                pending.delete()
                return Response({'detail': 'An account with this email already exists.'}, status=status.HTTP_400_BAD_REQUEST)

            data = pending.registration_data
            with transaction.atomic():
                user = User(
                    email=email,
                    password=pending.password,
                    first_name=str(data.get('first_name') or ''),
                    last_name=str(data.get('last_name') or ''),
                    account_type=pending.account_type,
                    is_email_verified=True,
                )
                user.save()
                if pending.account_type == User.ACCOUNT_EMPLOYER:
                    Company.objects.create(
                        owner=user,
                        name=str(data.get('company_name') or ''),
                        website=str(data.get('website') or ''),
                        industry=str(data.get('industry') or ''),
                        description=str(data.get('description') or ''),
                        contact_phone=str(data.get('contact_phone') or ''),
                        city=str(data.get('city') or ''),
                        country=str(data.get('country') or 'India'),
                    )
                else:
                    CandidateProfile.objects.create(
                        user=user,
                        first_name=str(data.get('first_name') or ''),
                        last_name=str(data.get('last_name') or ''),
                        country=str(data.get('country') or 'India'),
                    )
                    Notification.objects.create(
                        user=user,
                        type=Notification.TYPE_GENERAL,
                        title='Welcome to Theadal',
                        message='Complete your profile and add skills to unlock personalized job recommendations.',
                    )
                UserSettings.objects.create(user=user)
                otp.is_used = True
                otp.save(update_fields=['is_used'])
                pending.delete()
            return Response(_token_payload_for_user(user))

        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            return Response({'detail': 'Invalid verification code.'}, status=status.HTTP_400_BAD_REQUEST)

        otp = EmailOTP.objects.filter(user=user, code=code, is_used=False).order_by('-created_at').first()
        if otp is None or not otp.is_valid():
            return Response({'detail': 'The verification code is invalid or has expired.'}, status=status.HTTP_400_BAD_REQUEST)

        otp.is_used = True
        otp.save(update_fields=['is_used'])
        user.is_email_verified = True
        user.save(update_fields=['is_email_verified'])
        return Response(_token_payload_for_user(user))


class ResendOtpView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        email = str(request.data.get('email') or '').strip().lower()
        if not email:
            return Response({'detail': 'Email address is required.'}, status=status.HTTP_400_BAD_REQUEST)
        pending = PendingRegistration.objects.filter(email__iexact=email).first()
        if pending:
            _, wait_seconds = _issue_pending_otp(pending)
            if wait_seconds and wait_seconds != 60:
                return Response(
                    {'detail': f'Please wait {wait_seconds} seconds before resending.', 'retry_after': wait_seconds},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return Response({'message': 'OTP sent'})
        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            return Response({'message': 'If that email is registered, a new verification code has been sent.'})
        if user.is_email_verified:
            return Response({'detail': 'This email is already verified. Please sign in.'}, status=status.HTTP_400_BAD_REQUEST)
        latest = EmailOTP.objects.filter(user=user, is_used=False).order_by('-created_at').first()
        if latest:
            elapsed = (timezone.now() - latest.created_at).total_seconds()
            if elapsed < 60:
                wait_seconds = int(60 - elapsed)
                return Response(
                    {'detail': f'Please wait {wait_seconds} seconds before resending.', 'retry_after': wait_seconds},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
        _, message = issue_email_otp(user)
        return Response({'message': message})


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        email = str(request.data.get('email') or '').strip().lower()
        if email:
            user = User.objects.filter(email__iexact=email).first()
            if user is not None:
                uid = urlsafe_base64_encode(force_bytes(user.pk))
                token = default_token_generator.make_token(user)
                suffix = '&account_type=employer' if user.account_type == User.ACCOUNT_EMPLOYER else ''
                reset_link = f'{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}{suffix}'
                send_mail(
                    subject='Reset your Theadal password',
                    message=(
                        f'Hi {user.first_name or "there"},\n\n'
                        f'Reset your password using this link:\n{reset_link}\n\n'
                        'If you did not request a password reset, you can ignore this message.'
                    ),
                    from_email=settings.DEFAULT_FROM_EMAIL,
                    recipient_list=[user.email],
                    fail_silently=False,
                )
        return Response({'message': 'If there’s an account for this email, we’ve sent reset instructions.'})


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        uid = str(request.data.get('uid') or '')
        token = str(request.data.get('token') or '')
        password = str(request.data.get('password') or '')

        if len(password) < 8:
            return Response({'password': ['Password must be at least 8 characters long.']}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user_id = force_str(urlsafe_base64_decode(uid))
            user = User.objects.get(pk=user_id)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            return Response({'detail': 'This reset link is invalid or has expired.'}, status=status.HTTP_400_BAD_REQUEST)

        if not default_token_generator.check_token(user, token):
            return Response({'detail': 'This reset link is invalid or has expired.'}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(password)
        user.save(update_fields=['password'])
        return Response({'message': 'Your password has been updated. You can sign in now.'})


class AccountMeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({'user': UserSerializer(request.user).data})


# ---------------------------------------------------------------------------
# Profile, Dashboard & Recommendations
# ---------------------------------------------------------------------------

class ProfileMeView(APIView):
    permission_classes = [IsAuthenticated]

    def _response(self, user):
        profile = _get_or_create_profile(user)
        profile = CandidateProfile.objects.prefetch_related('skills', 'education', 'experience').get(pk=profile.pk)
        return Response({
            'user': UserSerializer(user).data,
            'profile': CandidateProfileSerializer(profile).data,
            'profile_completion': profile.completion_percentage(),
        })

    def get(self, request):
        return self._response(request.user)

    def patch(self, request):
        profile = _get_or_create_profile(request.user)
        serializer = CandidateProfileUpdateSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return self._response(request.user)


class DashboardView(APIView):
    permission_classes = [IsJobSeeker]

    def get(self, request):
        user = request.user
        profile = CandidateProfile.objects.prefetch_related('skills', 'education', 'experience').filter(user=user).first()
        if profile is None:
            profile = _get_or_create_profile(user)

        apps_qs = Application.objects.filter(user=user).select_related('job', 'job__company')
        counts_raw = dict(apps_qs.values('status').annotate(total=Count('id')).values_list('status', 'total'))
        application_counts = {
            'total': apps_qs.exclude(status=Application.STATUS_WITHDRAWN).count(),
            'applied': counts_raw.get(Application.STATUS_APPLIED, 0),
            'under_review': counts_raw.get(Application.STATUS_UNDER_REVIEW, 0),
            'shortlisted': counts_raw.get(Application.STATUS_SHORTLISTED, 0),
            'interview_scheduled': counts_raw.get(Application.STATUS_INTERVIEW, 0),
            'selected': counts_raw.get(Application.STATUS_SELECTED, 0),
            'rejected': counts_raw.get(Application.STATUS_REJECTED, 0),
            'withdrawn': counts_raw.get(Application.STATUS_WITHDRAWN, 0),
        }

        saved_ids = set(SavedJob.objects.filter(user=user).values_list('job_id', flat=True))
        applied_ids = set(
            apps_qs.exclude(status__in=[Application.STATUS_WITHDRAWN, Application.STATUS_REJECTED])
            .values_list('job_id', flat=True)
        )
        candidate_jobs = (
            Job.objects.filter(is_active=True, source_name__endswith='Live')
            .exclude(id__in=applied_ids)
            .select_related('company')
            .prefetch_related('skills')
        )
        if not candidate_jobs.exists():
            candidate_jobs = Job.objects.filter(is_active=True, source_name__endswith='Live').select_related('company').prefetch_related('skills')

        scored = []
        for job in candidate_jobs:
            match = compute_job_match(profile, job)
            scored.append((match['score'], job, match['reasons']))
        scored.sort(key=lambda item: (item[0], item[1].created_at), reverse=True)

        serializer_ctx = {'request': request, 'saved_job_ids': saved_ids}
        recommended_jobs = [
            {
                'job': JobSerializer(job, context=serializer_ctx).data,
                'score': score,
                'reasons': reasons,
            }
            for score, job, reasons in scored[:3]
        ]

        upcoming_interviews = Interview.objects.filter(
            user=user,
            starts_at__gte=timezone.now(),
        ).exclude(status=Interview.STATUS_CANCELLED).select_related('application__job').order_by('starts_at')[:4]

        recent_history = (
            ApplicationHistory.objects.filter(application__user=user)
            .select_related('application__job', 'application__job__company')
            .order_by('-created_at')[:5]
        )
        recent_activity = [
            {
                'id': item.id,
                'title': f'{item.get_status_display()} · {item.application.job.title}',
                'description': item.note or item.application.job.company_name,
                'job_title': item.application.job.title,
                'created_at': item.created_at,
            }
            for item in recent_history
        ]

        return Response({
            'profile_completion': profile.completion_percentage(),
            'application_counts': application_counts,
            'saved_jobs_count': len(saved_ids),
            'recommended_jobs': recommended_jobs,
            'upcoming_interviews': InterviewSerializer(upcoming_interviews, many=True).data,
            'recent_activity': recent_activity,
        })


class RecommendationsView(APIView):
    permission_classes = [IsJobSeeker]

    def get(self, request):
        user = request.user
        profile = CandidateProfile.objects.prefetch_related('skills', 'education', 'experience').filter(user=user).first()
        if profile is None:
            profile = _get_or_create_profile(user)

        saved_ids = set(SavedJob.objects.filter(user=user).values_list('job_id', flat=True))
        applied_ids = set(
            Application.objects.filter(user=user)
            .exclude(status__in=[Application.STATUS_WITHDRAWN, Application.STATUS_REJECTED])
            .values_list('job_id', flat=True)
        )
        jobs = (
            Job.objects.filter(is_active=True, source_name__endswith='Live')
            .exclude(id__in=applied_ids)
            .select_related('company')
            .prefetch_related('skills')
        )
        if not jobs.exists():
            jobs = Job.objects.filter(is_active=True, source_name__endswith='Live').select_related('company').prefetch_related('skills')

        scored = []
        for job in jobs:
            match = compute_job_match(profile, job)
            scored.append((match['score'], job, match))
        scored.sort(key=lambda item: (item[0], item[1].created_at), reverse=True)

        serializer_ctx = {'request': request, 'saved_job_ids': saved_ids}
        results = [
            {
                'job': JobSerializer(job, context=serializer_ctx).data,
                'score': match['score'],
                'reasons': match['reasons'],
                'matched_skills': match['matched_skills'],
                'missing_skills': match['missing_skills'],
            }
            for _, job, match in scored[:15]
        ]
        return Response(results)


# ---------------------------------------------------------------------------
# Jobs & Applications
# ---------------------------------------------------------------------------

class JobViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = JobSerializer
    permission_classes = [AllowAny]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        queryset = Job.objects.filter(is_active=True, source_name__endswith='Live').select_related('company').prefetch_related('skills')
        params = self.request.query_params

        category = params.get('category', '').strip().lower()
        if category in (Job.CATEGORY_PRIVATE, Job.CATEGORY_FOREIGN, Job.CATEGORY_GOVERNMENT):
            queryset = queryset.filter(category=category)

        search = params.get('search', '').strip()
        if search:
            terms = [t for t in search.split() if t]
            search_q = Q()
            for term in terms:
                search_q &= (
                    Q(title__icontains=term)
                    | Q(company__name__icontains=term)
                    | Q(company_name_override__icontains=term)
                    | Q(industry__icontains=term)
                    | Q(description__icontains=term)
                    | Q(qualifications__icontains=term)
                    | Q(skills__name__icontains=term)
                    | Q(city__icontains=term)
                    | Q(country__icontains=term)
                )
            queryset = queryset.filter(search_q).distinct()

        location = (params.get('location') or params.get('country') or '').strip()
        if location:
            parts = [p.strip() for p in location.split(',') if p.strip()]
            loc_q = Q()
            for part in parts:
                loc_q &= Q(city__icontains=part) | Q(country__icontains=part)
            queryset = queryset.filter(loc_q)

        job_type = params.get('job_type', '').strip()
        if job_type:
            queryset = queryset.filter(job_type=job_type)

        experience_level = params.get('experience_level', '').strip()
        if experience_level:
            queryset = queryset.filter(experience_level=experience_level)

        industry = params.get('industry', '').strip()
        if industry:
            queryset = queryset.filter(industry__icontains=industry)

        qualification = params.get('qualification', '').strip()
        if qualification:
            queryset = queryset.filter(qualifications__icontains=qualification)

        min_salary = params.get('min_salary', '').strip()
        if min_salary:
            try:
                value = float(min_salary)
                queryset = queryset.filter(Q(salary_max__gte=value) | Q(salary_min__gte=value))
            except ValueError:
                pass

        max_salary = params.get('max_salary', '').strip()
        if max_salary:
            try:
                value = float(max_salary)
                queryset = queryset.filter(Q(salary_min__lte=value) | Q(salary_max__lte=value))
            except ValueError:
                pass

        ordering = params.get('ordering', '-created_at').strip()
        if ordering == 'relevance' and search:
            queryset = queryset.annotate(
                relevance=Case(
                    When(title__icontains=search, then=Value(3)),
                    When(skills__name__icontains=search, then=Value(2)),
                    When(company__name__icontains=search, then=Value(1)),
                    default=Value(0),
                    output_field=IntegerField(),
                )
            ).order_by('-relevance', '-created_at').distinct()
        elif ordering == 'created_at':
            queryset = queryset.order_by('created_at')
        else:
            queryset = queryset.order_by('-created_at')

        return queryset

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.request.user.is_authenticated:
            context['saved_job_ids'] = set(
                SavedJob.objects.filter(user=self.request.user).values_list('job_id', flat=True)
            )
        else:
            context['saved_job_ids'] = set()
        return context

    def list(self, request, *args, **kwargs):
        ordering = request.query_params.get('ordering', '-created_at').strip()
        search = request.query_params.get('search', '').strip()
        live_param = request.query_params.get('live', '').strip().lower()
        if live_param in ('1', 'true', 'yes'):
            sync_live_jobs(search=search, force=True)
        else:
            threading.Thread(target=sync_live_jobs, kwargs={'search': search}, daemon=True).start()
        # Personalized relevance sort when logged in with no search term.
        if ordering == 'relevance' and not search and request.user.is_authenticated:
            profile = CandidateProfile.objects.prefetch_related('skills', 'education', 'experience').filter(user=request.user).first()
            if profile:
                all_jobs = list(self.get_queryset())
                all_jobs.sort(key=lambda j: (compute_job_match(profile, j)['score'], j.created_at), reverse=True)
                page = self.paginate_queryset(all_jobs)
                if page is not None:
                    serializer = self.get_serializer(page, many=True)
                    return self.get_paginated_response(serializer.data)
                serializer = self.get_serializer(all_jobs, many=True)
                return Response(serializer.data)
        return super().list(request, *args, **kwargs)

    @action(detail=False, methods=['post'], permission_classes=[AllowAny], url_path='sync')
    def sync_live(self, request):
        search = (request.data.get('search') or request.query_params.get('search') or '').strip()
        summary = sync_live_jobs(search=search, force=True)
        return Response({**summary, 'status': get_live_status()})

    @action(detail=False, methods=['get'], permission_classes=[AllowAny], url_path='live-status')
    def live_status(self, request):
        return Response(get_live_status())

    @action(detail=True, methods=['post'], permission_classes=[IsAuthenticated], url_path='save')
    def toggle_save(self, request, pk=None):
        job = self.get_object()
        saved_obj = SavedJob.objects.filter(user=request.user, job=job).first()
        if saved_obj is not None:
            saved_obj.delete()
            return Response({'saved': False})
        SavedJob.objects.create(user=request.user, job=job)
        return Response({'saved': True})

    @action(detail=True, methods=['post'], permission_classes=[IsJobSeeker], url_path='apply')
    @transaction.atomic
    def apply(self, request, pk=None):
        job = self.get_object()
        user = request.user
        profile = _get_or_create_profile(user)

        existing = Application.objects.filter(user=user, job=job).first()
        if existing and existing.status not in (Application.STATUS_WITHDRAWN, Application.STATUS_REJECTED):
            return Response(
                {'detail': 'You have already applied to this role.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        applicant_name = str(request.data.get('applicant_name') or user.full_name).strip()
        phone = str(request.data.get('phone') or profile.phone or '').strip()
        cover_letter = str(request.data.get('cover_letter') or '').strip()

        raw_answers = request.data.get('answers')
        parsed_answers = []
        if raw_answers:
            if isinstance(raw_answers, str):
                try:
                    raw_list = json.loads(raw_answers)
                except json.JSONDecodeError:
                    raw_list = []
            elif isinstance(raw_answers, list):
                raw_list = raw_answers
            else:
                raw_list = []

            questions = job.application_questions or []
            for index, item in enumerate(raw_list):
                if isinstance(item, dict) and 'question' in item:
                    parsed_answers.append({
                        'question': str(item.get('question') or ''),
                        'answer': str(item.get('answer') or ''),
                    })
                else:
                    question_text = questions[index] if index < len(questions) else f'Question {index + 1}'
                    parsed_answers.append({
                        'question': question_text,
                        'answer': str(item or ''),
                    })

        resume_obj = None
        uploaded_file = request.FILES.get('resume_file')
        resume_id = request.data.get('resume')
        if uploaded_file:
            file_error = validate_resume_upload(uploaded_file)
            if file_error:
                return Response({'resume_file': [file_error]}, status=status.HTTP_400_BAD_REQUEST)
            title = uploaded_file.name.rsplit('.', 1)[0][:200] or 'Uploaded resume'
            resume_obj = Resume.objects.create(user=user, title=title, file=uploaded_file)
        elif resume_id not in (None, ''):
            resume_obj = Resume.objects.filter(pk=resume_id, user=user).first()
            if resume_obj is None:
                return Response({'resume': ['Selected resume was not found.']}, status=status.HTTP_400_BAD_REQUEST)

        if existing:
            existing.status = Application.STATUS_APPLIED
            existing.applicant_name = applicant_name
            existing.applicant_phone = phone
            existing.cover_letter = cover_letter
            existing.answers = parsed_answers
            existing.resume = resume_obj
            existing.applied_at = timezone.now()
            existing.save()
            application = existing
            note = 'Re-submitted application'
        else:
            application = Application.objects.create(
                user=user,
                job=job,
                resume=resume_obj,
                applicant_name=applicant_name,
                applicant_phone=phone,
                cover_letter=cover_letter,
                answers=parsed_answers,
                status=Application.STATUS_APPLIED,
            )
            note = 'Application submitted'

        ApplicationHistory.objects.create(
            application=application,
            status=Application.STATUS_APPLIED,
            note=note,
        )

        if _get_or_create_settings(user).application_updates:
            Notification.objects.create(
                user=user,
                type=Notification.TYPE_APPLICATION,
                title=f'Application submitted: {job.title}',
                message=f'Your application to {job.company_name} has been added to your tracker.',
            )

        if job.company_id and job.company.owner_id:
            Notification.objects.create(
                user=job.company.owner,
                type=Notification.TYPE_APPLICATION,
                title=f'New applicant for {job.title}',
                message=f'{applicant_name} applied for {job.title}.',
            )

        serializer = ApplicationSerializer(application, context={'request': request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class ApplicationViewSet(viewsets.ModelViewSet):
    serializer_class = ApplicationSerializer
    permission_classes = [IsJobSeeker]
    http_method_names = ['get', 'patch', 'head', 'options']

    def get_queryset(self):
        return (
            Application.objects.filter(user=self.request.user)
            .select_related('job', 'job__company', 'resume')
            .prefetch_related('history')
            .order_by('-applied_at')
        )

    def partial_update(self, request, *args, **kwargs):
        application = self.get_object()
        new_status = request.data.get('status')
        if new_status != Application.STATUS_WITHDRAWN:
            return Response(
                {'detail': 'Candidates can only withdraw an application.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if application.status in (
            Application.STATUS_WITHDRAWN,
            Application.STATUS_REJECTED,
            Application.STATUS_SELECTED,
        ):
            return Response(
                {'detail': 'This application can no longer be withdrawn.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        application.status = Application.STATUS_WITHDRAWN
        application.save(update_fields=['status', 'updated_at'])
        ApplicationHistory.objects.create(
            application=application,
            status=Application.STATUS_WITHDRAWN,
            note='Withdrawn by candidate',
        )
        return Response(self.get_serializer(application).data)


# ---------------------------------------------------------------------------
# Career Roadmaps
# ---------------------------------------------------------------------------

class CareerRoadmapListView(generics.ListAPIView):
    serializer_class = CareerRoadmapSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        return CareerRoadmap.objects.prefetch_related('milestones').order_by('order', 'id')

    def get_serializer_context(self):
        context = super().get_serializer_context()
        completed_ids = set(
            MilestoneProgress.objects.filter(
                user=self.request.user,
                completed=True,
            ).values_list('milestone_id', flat=True)
        )
        context['completed_milestone_ids'] = completed_ids
        return context


class MilestoneProgressView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, milestone_id):
        milestone = get_object_or_404(RoadmapMilestone, pk=milestone_id)
        completed = bool(request.data.get('completed', False))
        progress, _ = MilestoneProgress.objects.update_or_create(
            user=request.user,
            milestone=milestone,
            defaults={
                'completed': completed,
                'completed_at': timezone.now() if completed else None,
            },
        )
        return Response({
            'milestone': milestone.id,
            'completed': progress.completed,
            'completed_at': progress.completed_at,
        })


# ---------------------------------------------------------------------------
# Resumes, Interviews, Notifications, Settings
# ---------------------------------------------------------------------------

class ResumeViewSet(viewsets.ModelViewSet):
    serializer_class = ResumeSerializer
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    pagination_class = None

    def get_queryset(self):
        return Resume.objects.filter(user=self.request.user).order_by('-updated_at', '-created_at')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=False, methods=['post'], url_path='upload', parser_classes=[MultiPartParser, FormParser])
    def upload(self, request):
        uploaded_file = request.FILES.get('file')
        if not uploaded_file:
            return Response({'file': ['Choose a resume file first.']}, status=status.HTTP_400_BAD_REQUEST)
        error = validate_resume_upload(uploaded_file)
        if error:
            return Response({'file': [error]}, status=status.HTTP_400_BAD_REQUEST)

        title = str(request.data.get('title') or '').strip() or uploaded_file.name.rsplit('.', 1)[0]
        resume = Resume.objects.create(
            user=request.user,
            title=title[:200],
            file=uploaded_file,
        )
        return Response(self.get_serializer(resume).data, status=status.HTTP_201_CREATED)


class InterviewViewSet(viewsets.ModelViewSet):
    serializer_class = InterviewSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        return Interview.objects.filter(user=self.request.user).select_related('application__job').order_by('starts_at')

    def perform_create(self, serializer):
        interview = serializer.save(user=self.request.user)
        if interview.application_id and interview.application.status in (
            Application.STATUS_APPLIED,
            Application.STATUS_UNDER_REVIEW,
            Application.STATUS_SHORTLISTED,
        ):
            app = interview.application
            app.status = Application.STATUS_INTERVIEW
            app.save(update_fields=['status', 'updated_at'])
            ApplicationHistory.objects.create(
                application=app,
                status=Application.STATUS_INTERVIEW,
                note=f'Scheduled: {interview.title}',
            )
        if _get_or_create_settings(self.request.user).interview_reminders:
            Notification.objects.create(
                user=self.request.user,
                type=Notification.TYPE_INTERVIEW,
                title=f'Interview scheduled: {interview.title}',
                message=f'{interview.company_name} · {interview.starts_at.strftime("%b %d, %Y at %I:%M %p")}',
            )


class NotificationViewSet(viewsets.ModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ['get', 'patch', 'delete', 'post', 'head', 'options']
    pagination_class = None

    def get_queryset(self):
        return Notification.objects.filter(user=self.request.user).order_by('-created_at', '-id')

    @action(detail=False, methods=['post'], url_path='mark-all-read')
    def mark_all_read(self, request):
        updated = self.get_queryset().filter(is_read=False).update(is_read=True)
        return Response({'updated': updated})


class SettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user_settings = _get_or_create_settings(request.user)
        return Response(UserSettingsSerializer(user_settings).data)

    def patch(self, request):
        user_settings = _get_or_create_settings(request.user)
        serializer = UserSettingsSerializer(user_settings, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        current_password = str(request.data.get('current_password') or '')
        new_password = str(request.data.get('new_password') or '')
        if not request.user.check_password(current_password):
            return Response(
                {'current_password': ['Your current password is incorrect.']},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(new_password) < 8:
            return Response(
                {'new_password': ['New password must be at least 8 characters long.']},
                status=status.HTTP_400_BAD_REQUEST,
            )
        request.user.set_password(new_password)
        request.user.save(update_fields=['password'])
        return Response({'detail': 'Password updated.'})


# ---------------------------------------------------------------------------
# Employer Portal
# ---------------------------------------------------------------------------

class EmployerDashboardView(APIView):
    permission_classes = [IsEmployer]

    def get(self, request):
        company = _get_or_create_company(request.user)
        jobs_qs = (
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
        apps_qs = (
            Application.objects.filter(job__company=company)
            .exclude(status=Application.STATUS_WITHDRAWN)
            .select_related('job', 'user', 'user__profile', 'resume')
            .order_by('-applied_at')
        )
        return Response({
            'company_name': company.name,
            'vacancies_active': jobs_qs.filter(is_active=True).count(),
            'vacancies_total': jobs_qs.count(),
            'applications_total': apps_qs.count(),
            'applications_new': apps_qs.filter(status=Application.STATUS_APPLIED).count(),
            'recent_jobs': EmployerJobSerializer(jobs_qs[:5], many=True, context={'request': request}).data,
            'recent_applications': EmployerApplicationSerializer(apps_qs[:5], many=True, context={'request': request}).data,
        })


class EmployerProfileView(APIView):
    permission_classes = [IsEmployer]

    def get(self, request):
        company = _get_or_create_company(request.user)
        return Response(CompanySerializer(company).data)

    def patch(self, request):
        company = _get_or_create_company(request.user)
        serializer = CompanySerializer(company, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class EmployerJobViewSet(viewsets.ModelViewSet):
    serializer_class = EmployerJobSerializer
    permission_classes = [IsEmployer]
    pagination_class = None

    def get_queryset(self):
        company = _get_or_create_company(self.request.user)
        return filter_employer_jobs_queryset(company, self.request.query_params)

    def perform_create(self, serializer):
        company = _get_or_create_company(self.request.user)
        serializer.save(company=company)


class EmployerApplicationViewSet(viewsets.ModelViewSet):
    serializer_class = EmployerApplicationSerializer
    permission_classes = [IsEmployer]
    http_method_names = ['get', 'post', 'patch', 'head', 'options']
    pagination_class = None

    def create(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Method "POST" not allowed.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def get_queryset(self):
        company = _get_or_create_company(self.request.user)
        return (
            Application.objects.filter(job__company=company)
            .select_related('job', 'job__company', 'user', 'user__profile', 'resume')
            .prefetch_related(
                'job__skills',
                'user__profile__skills',
                'user__profile__education',
                'user__profile__experience',
            )
            .order_by('-applied_at')
        )

    def list(self, request, *args, **kwargs):
        company = _get_or_create_company(request.user)
        scored_pairs = filter_employer_applications(company, request.query_params)
        match_cache = {app.id: match for app, match in scored_pairs}
        serializer = self.get_serializer(
            [app for app, _ in scored_pairs],
            many=True,
            context={'request': request, 'match_cache': match_cache},
        )
        return Response(serializer.data)

    def partial_update(self, request, *args, **kwargs):
        application = self.get_object()
        new_status = str(request.data.get('status') or '').strip()
        allowed = {
            Application.STATUS_UNDER_REVIEW,
            Application.STATUS_SHORTLISTED,
            Application.STATUS_INTERVIEW,
            Application.STATUS_SELECTED,
            Application.STATUS_REJECTED,
        }
        if application.status == Application.STATUS_WITHDRAWN:
            raise PermissionDenied('Cannot update an application that was withdrawn by the candidate.')
        if new_status not in allowed:
            return Response({'status': ['Choose a valid recruiter status.']}, status=status.HTTP_400_BAD_REQUEST)

        note = str(request.data.get('note') or f'Updated by {application.job.company_name}').strip()
        application.status = new_status
        application.save(update_fields=['status', 'updated_at'])
        ApplicationHistory.objects.create(
            application=application,
            status=new_status,
            note=note[:300],
        )
        if _get_or_create_settings(application.user).application_updates:
            Notification.objects.create(
                user=application.user,
                type=Notification.TYPE_APPLICATION,
                title=f'Application update: {application.job.title}',
                message=f'Your status at {application.job.company_name} is now {application.get_status_display()}.',
            )
        return Response(self.get_serializer(application).data)

    @action(detail=True, methods=['post'], url_path='schedule-interview')
    def schedule_interview(self, request, pk=None):
        application = self.get_object()
        if application.status == Application.STATUS_WITHDRAWN:
            raise PermissionDenied('Cannot schedule an interview for a withdrawn application.')
        starts_at = parse_datetime(str(request.data.get('starts_at') or '').strip())
        ends_at = parse_datetime(str(request.data.get('ends_at') or '').strip())
        title = str(request.data.get('title') or '').strip()
        mode = str(request.data.get('mode') or Interview.MODE_VIDEO).strip()

        if starts_at is None or ends_at is None:
            return Response({'detail': 'Choose valid interview start and end times.'}, status=status.HTTP_400_BAD_REQUEST)
        if timezone.is_naive(starts_at):
            starts_at = timezone.make_aware(starts_at)
        if timezone.is_naive(ends_at):
            ends_at = timezone.make_aware(ends_at)
        if ends_at <= starts_at:
            return Response({'detail': 'Interview end time must be after the start time.'}, status=status.HTTP_400_BAD_REQUEST)
        if mode not in dict(Interview.MODE_CHOICES):
            return Response({'mode': ['Choose a valid interview mode.']}, status=status.HTTP_400_BAD_REQUEST)
        if not title:
            title = f'{application.job.title} interview'

        interview = Interview.objects.create(
            user=application.user,
            application=application,
            title=title,
            company_name=application.job.company_name,
            starts_at=starts_at,
            ends_at=ends_at,
            mode=mode,
            location=str(request.data.get('location') or '').strip(),
            notes=str(request.data.get('notes') or '').strip(),
        )
        application.status = Application.STATUS_INTERVIEW
        application.save(update_fields=['status', 'updated_at'])
        ApplicationHistory.objects.create(
            application=application,
            status=Application.STATUS_INTERVIEW,
            note=f'Scheduled: {title}',
        )
        if _get_or_create_settings(application.user).application_updates:
            Notification.objects.create(
                user=application.user,
                type=Notification.TYPE_INTERVIEW,
                title=f'Interview scheduled: {title}',
                message=f'{application.job.company_name} · {starts_at.strftime("%b %d, %Y at %I:%M %p")}',
            )

        return Response(InterviewSerializer(interview).data, status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------------------
# Recruiter AI Agent (Gemini Function Calling + Voice Assistant)
# ---------------------------------------------------------------------------

class EmployerAgentStatusView(APIView):
    permission_classes = [IsEmployer]

    def get(self, request):
        company = _get_or_create_company(request.user)
        insights = build_company_insights(company)
        return Response({
            'configured': is_gemini_configured(),
            'provider': 'gemini',
            'model': get_gemini_model(),
            'tts_model': get_gemini_tts_model(),
            'company_name': company.name,
            'insights': insights,
            'capabilities': [
                'filter_vacancies',
                'filter_applicants',
                'rank_candidates_for_vacancy',
                'compare_applicants',
                'get_pipeline_analytics',
                'screen_candidate',
                'draft_recruiter_outreach',
                'safe_status_actions',
                'voice_assistant',
                'tanglish_and_tamil',
            ],
            'quick_prompts': [
                'Show active vacancies with no applicants yet',
                'Rank top applicants by AI match score',
                'Give me a hiring pipeline overview',
                'Chennai la irukura active vacancies kaattu',
                'Shortlist or review new applicants',
                'Filter applicants with uploaded resume',
            ],
        })


class EmployerAgentInsightsView(APIView):
    permission_classes = [IsEmployer]

    def get(self, request):
        company = _get_or_create_company(request.user)
        return Response(build_company_insights(company))


class EmployerAgentChatView(APIView):
    permission_classes = [IsEmployer]

    def post(self, request):
        question = str(request.data.get('message') or '').strip()
        if not question:
            return Response(
                {'detail': 'Please type or speak a request for the recruiter agent.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        history = request.data.get('history')
        if not isinstance(history, list):
            history = []

        page_context = request.data.get('page_context')
        if not isinstance(page_context, dict):
            page_context = {}

        preferred_language = str(request.data.get('language') or '').strip().lower() or None
        company = _get_or_create_company(request.user)

        try:
            payload = run_recruiter_ai_agent(
                company=company,
                request=request,
                message=question,
                history=history,
                page_context=page_context,
                preferred_language=preferred_language,
            )
            return Response(payload)
        except GeminiAPIError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)


class EmployerAgentActionView(APIView):
    """Execute a recruiter-confirmed pending_action returned by the AI agent."""

    permission_classes = [IsEmployer]

    @transaction.atomic
    def post(self, request):
        company = _get_or_create_company(request.user)
        action_type = str(request.data.get('type') or '').strip()

        if action_type == 'update_application_status':
            new_status = str(request.data.get('new_status') or '').strip().lower()
            if new_status not in ALLOWED_EMPLOYER_STATUSES:
                return Response({'detail': 'Choose a valid recruiter status.'}, status=status.HTTP_400_BAD_REQUEST)
            raw_ids = request.data.get('application_ids')
            if not isinstance(raw_ids, list) or not raw_ids:
                return Response({'detail': 'No applications specified.'}, status=status.HTTP_400_BAD_REQUEST)
            clean_ids = []
            for val in raw_ids:
                try:
                    clean_ids.append(int(val))
                except (TypeError, ValueError):
                    pass
            note = str(request.data.get('note') or f'Updated via Recruiter AI Agent by {company.name}').strip()[:300]
            apps = list(
                Application.objects.filter(job__company=company, id__in=clean_ids)
                .exclude(status=Application.STATUS_WITHDRAWN)
                .select_related('job', 'user')
            )
            if not apps:
                return Response({'detail': 'No matching active applications found.'}, status=status.HTTP_404_NOT_FOUND)
            updated = []
            for app in apps:
                app.status = new_status
                app.save(update_fields=['status', 'updated_at'])
                ApplicationHistory.objects.create(
                    application=app,
                    status=new_status,
                    note=note,
                )
                if _get_or_create_settings(app.user).application_updates:
                    Notification.objects.create(
                        user=app.user,
                        type=Notification.TYPE_APPLICATION,
                        title=f'Application update: {app.job.title}',
                        message=f'Your status at {company.name} is now {app.get_status_display()}.',
                    )
                updated.append({
                    'id': app.id,
                    'name': app.applicant_name or app.user.full_name,
                    'status': app.status,
                    'status_display': app.get_status_display(),
                })
            return Response({
                'ok': True,
                'type': action_type,
                'updated_count': len(updated),
                'updated': updated,
                'message': f"Updated {len(updated)} applicant{'s' if len(updated) != 1 else ''} to {updated[0]['status_display']}.",
            })

        if action_type == 'toggle_vacancy_status':
            job_id = request.data.get('job_id')
            if not str(job_id or '').isdigit():
                return Response({'detail': 'Invalid vacancy ID.'}, status=status.HTTP_400_BAD_REQUEST)
            job = get_object_or_404(Job, company=company, pk=int(job_id))
            is_active = bool(request.data.get('is_active'))
            job.is_active = is_active
            job.save(update_fields=['is_active', 'updated_at'])
            label = 'published' if is_active else 'closed'
            return Response({
                'ok': True,
                'type': action_type,
                'job_id': job.id,
                'is_active': job.is_active,
                'message': f'Vacancy "{job.title}" is now {label}.',
            })

        return Response({'detail': 'Unsupported action type.'}, status=status.HTTP_400_BAD_REQUEST)


class EmployerAgentScreenView(APIView):
    """Run deep structured Gemini screening analysis on a single applicant."""

    permission_classes = [IsEmployer]

    def post(self, request, application_id):
        company = _get_or_create_company(request.user)
        application = get_object_or_404(
            Application.objects.select_related('job', 'job__company', 'user', 'user__profile', 'resume')
            .prefetch_related(
                'job__skills',
                'user__profile__skills',
                'user__profile__education',
                'user__profile__experience',
            ),
            pk=application_id,
            job__company=company,
        )
        language = str(request.data.get('language') or 'en').strip().lower()
        try:
            brief = screen_application_with_ai(application, language=language)
            return Response({
                'application_id': application.id,
                'candidate_name': application.applicant_name or application.user.full_name,
                'job_title': application.job.title,
                'current_status': application.status,
                'brief': brief,
            })
        except GeminiAPIError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)


class EmployerAgentTTSView(APIView):
    """Optional HD voice playback using Gemini TTS."""

    permission_classes = [IsEmployer]

    def post(self, request):
        text = str(request.data.get('text') or '').strip()
        voice_name = str(request.data.get('voice_name') or 'Kore').strip() or 'Kore'
        if not text:
            return Response({'detail': 'Text is required for speech synthesis.'}, status=status.HTTP_400_BAD_REQUEST)
        if not is_gemini_configured():
            return Response({'detail': 'The AI service is not configured.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        try:
            audio_b64, mime_type, model = synthesize_gemini_tts(text=text, voice_name=voice_name)
            return Response({
                'audio_base64': audio_b64,
                'mime_type': mime_type,
                'model': model,
                'voice_name': voice_name,
            })
        except GeminiAPIError as exc:
            return Response({'detail': exc.message}, status=exc.status_code)


# ---------------------------------------------------------------------------
# AI Career Assistant (Gemini)
# ---------------------------------------------------------------------------

def _find_assistant_jobs(question: str, request, profile=None, limit: int = 4) -> list[dict]:
    """Retrieve real Theadal jobs relevant to the user's question for grounding Gemini replies."""
    lower = question.lower()
    wants_matches = bool(re.search(r'\b(match|recommend|my skill|my profile|fit for me|best role|suggest)\b', lower))
    if re.search(r'\b(government|govt|ssc|upsc|railway|rrb|ibps|bank po|tnpsc|isro|drdo|exam)\b', lower):
        category = Job.CATEGORY_GOVERNMENT
    elif re.search(r'\b(foreign|international|abroad|visa|overseas|germany|berlin|munich|singapore|canada|toronto|australia|sydney|london|united kingdom|uk|dubai|uae)\b', lower):
        category = Job.CATEGORY_FOREIGN
    elif re.search(r'\b(private sector|private jobs?)\b', lower):
        category = Job.CATEGORY_PRIVATE
    else:
        category = ''

    saved_ids = set()
    if request.user.is_authenticated:
        saved_ids = set(SavedJob.objects.filter(user=request.user).values_list('job_id', flat=True))
    serializer_ctx = {'request': request, 'saved_job_ids': saved_ids}

    if wants_matches and profile is not None:
        applied_ids = set(
            Application.objects.filter(user=request.user)
            .exclude(status__in=[Application.STATUS_WITHDRAWN, Application.STATUS_REJECTED])
            .values_list('job_id', flat=True)
        )
        qs = Job.objects.filter(is_active=True, source_name__endswith='Live').exclude(id__in=applied_ids).select_related('company').prefetch_related('skills')
        if category:
            qs = qs.filter(category=category)
        scored = []
        for job in qs:
            match = compute_job_match(profile, job)
            scored.append((match['score'], job))
        scored.sort(key=lambda item: (item[0], item[1].created_at), reverse=True)
        results = []
        for score, job in scored[:limit]:
            data = JobSerializer(job, context=serializer_ctx).data
            data['match_score'] = score
            results.append(data)
        return results

    # Extract optional location ("in Germany", "at Bengaluru", etc.)
    location = ''
    loc_match = re.search(r'\b(?:in|at|near)\s+([a-z][a-z\s-]{1,40}?)(?:\s*[?.!,]|$)', question, re.IGNORECASE)
    if loc_match:
        location = loc_match.group(1).strip()

    cleaned = re.sub(
        r'^(please\s+)?(can you\s+)?(show|find|search|list|suggest|get|give)\s+(me\s+)?(some\s+|the\s+|all\s+)?',
        '',
        question,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r'\b(jobs?|roles?|opportunities|openings?|vacancies|please|that match my profile|that match my skills|near me|government|govt|exam|public service|foreign|international|abroad|visa|private|sector|for|with|and|the|help|me|prepare|interview|how|what|should|about)\b',
        ' ',
        cleaned,
        flags=re.IGNORECASE,
    )
    if location:
        cleaned = re.sub(re.escape(location), ' ', cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r'[^a-zA-Z0-9+#.\s-]', ' ', cleaned).strip()
    search_terms = [t for t in cleaned.split() if len(t) >= 2][:4]

    qs = Job.objects.filter(is_active=True, source_name__endswith='Live').select_related('company').prefetch_related('skills')
    if category:
        qs = qs.filter(category=category)
    if location:
        qs = qs.filter(Q(city__icontains=location) | Q(country__icontains=location))

    matched_qs = qs
    if search_terms:
        term_q = Q()
        for term in search_terms:
            term_q |= (
                Q(title__icontains=term)
                | Q(company__name__icontains=term)
                | Q(industry__icontains=term)
                | Q(skills__name__icontains=term)
                | Q(city__icontains=term)
                | Q(country__icontains=term)
            )
        narrowed = qs.filter(term_q).distinct()
        if narrowed.exists():
            matched_qs = narrowed
        elif not category and not location:
            # General career question without matching job keywords — don't dump unrelated roles
            if re.search(r'\b(interview|resume|cv|cover letter|salary|negotiate|roadmap|prepare|tip|advice)\b', lower):
                return []
            return []

    # Avoid attaching job cards to purely conversational interview/resume questions with no role filter
    if not category and not location and not search_terms:
        if re.search(r'\b(interview|resume|cv|cover letter|salary|negotiate|roadmap|prepare|tip|advice|hi|hello|hey)\b', lower):
            return []

    jobs_list = list(matched_qs.order_by('-created_at')[:limit])
    results = []
    for job in jobs_list:
        data = JobSerializer(job, context=serializer_ctx).data
        if profile is not None:
            data['match_score'] = compute_job_match(profile, job)['score']
        results.append(data)
    return results


def _build_local_fallback_reply(question: str, jobs: list[dict]) -> str:
    if re.search(r'\b(interview|prepare)\b', question, re.IGNORECASE):
        return (
            'Open your interview schedule to review upcoming rounds, meeting links, and notes. '
            'Full AI mock interview coaching is not switched on yet.'
        )
    if jobs:
        return (
            f'I found {len(jobs)} role{"s" if len(jobs) != 1 else ""} to explore below. '
            'Full AI career advice is not switched on yet.'
        )
    return (
        'I could not find a close role match for that wording. Try a job title, skill, or country — '
        'as full AI conversations are not switched on yet.'
    )


class AssistantStatusView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({
            'configured': is_gemini_configured(),
            'provider': 'gemini',
            'model': get_gemini_model(),
        })


class AssistantChatView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        question = str(request.data.get('message') or '').strip()
        if not question:
            return Response(
                {'detail': 'Please enter a message for the assistant.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        history = request.data.get('history')
        if not isinstance(history, list):
            history = []

        profile = None
        user_context = None
        if request.user.is_authenticated and request.user.account_type == User.ACCOUNT_JOB_SEEKER:
            profile = CandidateProfile.objects.prefetch_related('skills', 'education', 'experience').filter(user=request.user).first()
            if profile is None:
                profile = _get_or_create_profile(request.user)
            upcoming_interviews = Interview.objects.filter(
                user=request.user,
                starts_at__gte=timezone.now(),
            ).exclude(status=Interview.STATUS_CANCELLED).count()
            active_applications = Application.objects.filter(user=request.user).exclude(
                status__in=[Application.STATUS_WITHDRAWN, Application.STATUS_REJECTED]
            ).count()
            user_context = {
                'name': request.user.full_name,
                'headline': profile.headline,
                'location': ', '.join(p for p in [profile.city, profile.country] if p),
                'years_experience': float(profile.years_experience or 0),
                'skills': [s.name for s in profile.skills.all()],
                'upcoming_interviews': upcoming_interviews,
                'active_applications': active_applications,
            }

        language = str(request.data.get('language') or 'en')
        search_hint = str(request.data.get('search_hint') or '').strip()
        jobs = _find_assistant_jobs(search_hint or question, request, profile=profile, limit=4)

        if not is_gemini_configured():
            return Response({
                'reply': _build_local_fallback_reply(question, jobs),
                'jobs': jobs,
                'provider': 'local',
                'model': get_gemini_model(),
                'ai_powered': False,
                'configured': False,
            })

        try:
            reply, used_model = generate_career_reply(
                message=question,
                history=history,
                user_context=user_context,
                jobs=jobs,
                language=language,
            )
        except GeminiAPIError as exc:
            return Response(
                {'detail': exc.message, 'jobs': jobs},
                status=exc.status_code,
            )

        return Response({
            'reply': reply,
            'jobs': jobs,
            'provider': 'gemini',
            'model': used_model,
            'ai_powered': True,
            'configured': True,
        })


class InterviewRemindersView(APIView):
    """Return non-cancelled interviews starting within the next 24 hours."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        user_settings = _get_or_create_settings(request.user)
        if not user_settings.interview_reminders:
            return Response({'enabled': False, 'reminders': []})

        now = timezone.now()
        window_end = now + timezone.timedelta(hours=24)
        due_interviews = (
            Interview.objects.filter(
                user=request.user,
                starts_at__gte=now,
                starts_at__lte=window_end,
            )
            .exclude(status=Interview.STATUS_CANCELLED)
            .select_related('application__job')
            .order_by('starts_at')
        )

        first_name = (request.user.first_name or 'there').strip()
        reminders = []
        for interview in due_interviews:
            delta_seconds = max(0, int((interview.starts_at - now).total_seconds()))
            hours_until = delta_seconds // 3600
            minutes_until = (delta_seconds % 3600) // 60
            local_start = timezone.localtime(interview.starts_at)
            when_str = local_start.strftime('%B %d at %I:%M %p').replace(' 0', ' ')

            if hours_until >= 1:
                countdown = f'{hours_until} hour{"s" if hours_until != 1 else ""}'
                if minutes_until > 0:
                    countdown = f'{countdown} and {minutes_until} minute{"s" if minutes_until != 1 else ""}'
            else:
                mins = max(1, minutes_until)
                countdown = f'{mins} minute{"s" if mins != 1 else ""}'

            mode_label = interview.get_mode_display().lower()
            spoken_message = (
                f'Hello {first_name}, this is your Theadal interview reminder. '
                f'You have {interview.title} with {interview.company_name} '
                f'in {countdown}, on {when_str}, via {mode_label}. '
                'Take a moment to review your notes, and best of luck!'
            )

            # Record a single in-app notification per scheduled slot.
            notif_title = f'24h reminder: {interview.title}'
            notif_cutoff = interview.starts_at - timezone.timedelta(hours=25)
            already_notified = Notification.objects.filter(
                user=request.user,
                type=Notification.TYPE_INTERVIEW,
                title=notif_title,
                created_at__gte=notif_cutoff,
            ).exists()
            if not already_notified:
                Notification.objects.create(
                    user=request.user,
                    type=Notification.TYPE_INTERVIEW,
                    title=notif_title,
                    message=f'{interview.company_name} · {when_str} ({interview.get_mode_display()}). Coming up in {countdown}.',
                )

            item = InterviewSerializer(interview).data
            item.update({
                'hours_until': hours_until,
                'minutes_until': minutes_until,
                'countdown_label': countdown,
                'spoken_message': spoken_message,
            })
            reminders.append(item)

        return Response({'enabled': True, 'reminders': reminders})


class JobStreamView(View):
    """Server-Sent Events stream for real-time job server status and updates."""

    def get(self, request):
        def event_stream():
            initial = get_live_status()
            yield f'event: status\ndata: {json.dumps(initial)}\n\n'
            last_key = (
                initial['total_active_jobs'],
                initial['live_jobs_count'],
                initial['last_synced_at'],
            )
            for _ in range(12):
                time.sleep(5)
                current = get_live_status()
                current_key = (
                    current['total_active_jobs'],
                    current['live_jobs_count'],
                    current['last_synced_at'],
                )
                if current_key != last_key:
                    last_key = current_key
                    yield f'event: jobs_updated\ndata: {json.dumps(current)}\n\n'
                else:
                    yield ': keep-alive\n\n'

        response = StreamingHttpResponse(event_stream(), content_type='text/event-stream')
        response['Cache-Control'] = 'no-cache'
        response['X-Accel-Buffering'] = 'no'
        return response
