from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.utils import timezone


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError('An email address is required.')
        normalized = self.normalize_email(email).strip().lower()
        user = self.model(email=normalized, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('is_email_verified', True)
        extra_fields.setdefault('account_type', User.ACCOUNT_JOB_SEEKER)
        if extra_fields.get('is_staff') is not True:
            raise ValueError('Superuser must have is_staff=True.')
        if extra_fields.get('is_superuser') is not True:
            raise ValueError('Superuser must have is_superuser=True.')
        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    ACCOUNT_JOB_SEEKER = 'job_seeker'
    ACCOUNT_EMPLOYER = 'employer'
    ACCOUNT_TYPE_CHOICES = [
        (ACCOUNT_JOB_SEEKER, 'Job seeker'),
        (ACCOUNT_EMPLOYER, 'Employer'),
    ]

    email = models.EmailField(unique=True)
    first_name = models.CharField(max_length=150, blank=True)
    last_name = models.CharField(max_length=150, blank=True)
    account_type = models.CharField(
        max_length=20,
        choices=ACCOUNT_TYPE_CHOICES,
        default=ACCOUNT_JOB_SEEKER,
    )
    is_email_verified = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(default=timezone.now)

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    objects = UserManager()

    class Meta:
        ordering = ['-date_joined']

    def __str__(self):
        return self.email

    @property
    def full_name(self):
        return f'{self.first_name} {self.last_name}'.strip() or self.email


class EmailOTP(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='otps')
    code = models.CharField(max_length=6)
    expires_at = models.DateTimeField()
    is_used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def is_valid(self):
        return not self.is_used and self.expires_at > timezone.now()

    def __str__(self):
        return f'OTP for {self.user.email} ({self.code})'


class PendingRegistration(models.Model):
    email = models.EmailField(unique=True)
    password = models.CharField(max_length=128)
    account_type = models.CharField(max_length=20)
    registration_data = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'Pending registration for {self.email}'


class PendingEmailOTP(models.Model):
    registration = models.ForeignKey(
        PendingRegistration,
        on_delete=models.CASCADE,
        related_name='otps',
    )
    code = models.CharField(max_length=6)
    expires_at = models.DateTimeField()
    is_used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def is_valid(self):
        return not self.is_used and self.expires_at > timezone.now()


class Skill(models.Model):
    name = models.CharField(max_length=100, unique=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name

    @classmethod
    def sync_list(cls, names):
        result = []
        seen = set()
        for raw in names or []:
            if isinstance(raw, dict):
                label = str(raw.get('name') or '').strip()
            else:
                label = str(raw or '').strip()
            if not label:
                continue
            key = label.lower()
            if key in seen:
                continue
            seen.add(key)
            existing = cls.objects.filter(name__iexact=label).first()
            if existing is None:
                existing = cls.objects.create(name=label[:100])
            result.append(existing)
        return result


class CandidateProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    first_name = models.CharField(max_length=150, blank=True)
    last_name = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=50, blank=True)
    city = models.CharField(max_length=120, blank=True)
    country = models.CharField(max_length=120, default='India', blank=True)
    headline = models.CharField(max_length=250, blank=True)
    summary = models.TextField(blank=True)
    years_experience = models.DecimalField(max_digits=4, decimal_places=1, default=0)
    education_level = models.CharField(max_length=120, blank=True)
    linkedin_url = models.URLField(max_length=500, blank=True)
    portfolio_url = models.URLField(max_length=500, blank=True)
    skills = models.ManyToManyField(Skill, blank=True, related_name='profiles')
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'Profile: {self.user.email}'

    def completion_percentage(self) -> int:
        checks = [
            bool((self.first_name or self.user.first_name).strip()),
            bool(self.phone.strip()),
            bool(self.city.strip() and self.country.strip()),
            bool(self.headline.strip()),
            bool(self.summary.strip()),
            self.skills.exists(),
            bool(self.education_level.strip()),
            self.education.exists(),
            self.experience.exists(),
            self.user.resumes.exists(),
        ]
        return round((sum(checks) / len(checks)) * 100)


class EducationEntry(models.Model):
    profile = models.ForeignKey(CandidateProfile, on_delete=models.CASCADE, related_name='education')
    institution = models.CharField(max_length=200, blank=True)
    qualification = models.CharField(max_length=200, blank=True)
    field_of_study = models.CharField(max_length=200, blank=True)
    start_year = models.PositiveIntegerField(null=True, blank=True)
    end_year = models.PositiveIntegerField(null=True, blank=True)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ['-end_year', '-start_year', 'id']

    def __str__(self):
        return f'{self.qualification} - {self.institution}'.strip(' -')


class ExperienceEntry(models.Model):
    profile = models.ForeignKey(CandidateProfile, on_delete=models.CASCADE, related_name='experience')
    company = models.CharField(max_length=200, blank=True)
    title = models.CharField(max_length=200, blank=True)
    location = models.CharField(max_length=200, blank=True)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    is_current = models.BooleanField(default=False)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ['-is_current', '-start_date', 'id']

    def __str__(self):
        return f'{self.title} at {self.company}'.strip()


class Company(models.Model):
    owner = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='company',
    )
    name = models.CharField(max_length=200)
    website = models.URLField(max_length=500, blank=True)
    industry = models.CharField(max_length=150, blank=True)
    description = models.TextField(blank=True)
    logo_url = models.URLField(max_length=500, blank=True)
    contact_phone = models.CharField(max_length=50, blank=True)
    city = models.CharField(max_length=120, blank=True)
    country = models.CharField(max_length=120, default='India', blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = 'Companies'
        ordering = ['name']

    def __str__(self):
        return self.name


class Job(models.Model):
    CATEGORY_PRIVATE = 'private'
    CATEGORY_FOREIGN = 'foreign'
    CATEGORY_GOVERNMENT = 'government'
    CATEGORY_CHOICES = [
        (CATEGORY_PRIVATE, 'Private sector'),
        (CATEGORY_FOREIGN, 'International'),
        (CATEGORY_GOVERNMENT, 'Government'),
    ]

    TYPE_FULL_TIME = 'full_time'
    TYPE_PART_TIME = 'part_time'
    TYPE_CONTRACT = 'contract'
    TYPE_INTERNSHIP = 'internship'
    JOB_TYPE_CHOICES = [
        (TYPE_FULL_TIME, 'Full time'),
        (TYPE_PART_TIME, 'Part time'),
        (TYPE_CONTRACT, 'Contract'),
        (TYPE_INTERNSHIP, 'Internship'),
    ]

    EXP_ENTRY = 'entry'
    EXP_MID = 'mid'
    EXP_SENIOR = 'senior'
    EXP_LEAD = 'lead'
    EXPERIENCE_CHOICES = [
        (EXP_ENTRY, 'Entry level'),
        (EXP_MID, 'Mid level'),
        (EXP_SENIOR, 'Senior'),
        (EXP_LEAD, 'Lead'),
    ]

    EMPLOYER_SOURCE_NAME = 'Theadal employer listing'

    company = models.ForeignKey(Company, on_delete=models.CASCADE, null=True, blank=True, related_name='jobs')
    company_name_override = models.CharField(max_length=200, blank=True)
    title = models.CharField(max_length=200)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default=CATEGORY_PRIVATE)
    job_type = models.CharField(max_length=20, choices=JOB_TYPE_CHOICES, default=TYPE_FULL_TIME)
    experience_level = models.CharField(max_length=20, choices=EXPERIENCE_CHOICES, default=EXP_ENTRY)
    industry = models.CharField(max_length=150, blank=True)
    city = models.CharField(max_length=120, blank=True)
    country = models.CharField(max_length=120, default='India', blank=True)
    salary_min = models.DecimalField(max_digits=12, decimal_places=0, null=True, blank=True)
    salary_max = models.DecimalField(max_digits=12, decimal_places=0, null=True, blank=True)
    salary_currency = models.CharField(max_length=10, default='INR')
    description = models.TextField()
    qualifications = models.TextField(blank=True)
    application_questions = models.JSONField(default=list, blank=True)
    skills = models.ManyToManyField(Skill, blank=True, related_name='jobs')
    application_deadline = models.DateField(null=True, blank=True)
    application_url = models.URLField(max_length=500, blank=True)
    source_name = models.CharField(max_length=120, default='Theadal curated')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.title} ({self.company_name})'

    @property
    def company_name(self):
        if self.company_id:
            return self.company.name
        return self.company_name_override or 'Employer'


class SavedJob(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='saved_jobs')
    job = models.ForeignKey(Job, on_delete=models.CASCADE, related_name='saved_by')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['user', 'job'], name='unique_saved_job'),
        ]

    def __str__(self):
        return f'{self.user.email} saved {self.job.title}'


class Resume(models.Model):
    TEMPLATE_CLASSIC = 'classic'
    TEMPLATE_MODERN = 'modern'
    TEMPLATE_MINIMAL = 'minimal'
    TEMPLATE_CHOICES = [
        (TEMPLATE_CLASSIC, 'Classic'),
        (TEMPLATE_MODERN, 'Modern'),
        (TEMPLATE_MINIMAL, 'Minimal'),
        ('executive', 'Executive'),
        ('elegant', 'Elegant'),
        ('bold', 'Bold'),
        ('compact', 'Compact'),
        ('creative', 'Creative'),
        ('timeline', 'Timeline'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='resumes')
    title = models.CharField(max_length=200, default='My resume')
    template = models.CharField(max_length=20, choices=TEMPLATE_CHOICES, default=TEMPLATE_CLASSIC)
    content = models.JSONField(default=dict, blank=True)
    file = models.FileField(upload_to='resumes/files/', null=True, blank=True)
    photo = models.ImageField(upload_to='resumes/photos/', null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at', '-created_at']

    def __str__(self):
        return f'{self.title} ({self.user.email})'


class Application(models.Model):
    STATUS_APPLIED = 'applied'
    STATUS_UNDER_REVIEW = 'under_review'
    STATUS_SHORTLISTED = 'shortlisted'
    STATUS_INTERVIEW = 'interview_scheduled'
    STATUS_SELECTED = 'selected'
    STATUS_REJECTED = 'rejected'
    STATUS_WITHDRAWN = 'withdrawn'
    STATUS_CHOICES = [
        (STATUS_APPLIED, 'Applied'),
        (STATUS_UNDER_REVIEW, 'Under review'),
        (STATUS_SHORTLISTED, 'Shortlisted'),
        (STATUS_INTERVIEW, 'Interview scheduled'),
        (STATUS_SELECTED, 'Selected'),
        (STATUS_REJECTED, 'Rejected'),
        (STATUS_WITHDRAWN, 'Withdrawn'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='applications')
    job = models.ForeignKey(Job, on_delete=models.CASCADE, related_name='applications')
    resume = models.ForeignKey(Resume, on_delete=models.SET_NULL, null=True, blank=True, related_name='applications')
    applicant_name = models.CharField(max_length=150, blank=True)
    applicant_phone = models.CharField(max_length=50, blank=True)
    cover_letter = models.TextField(blank=True)
    answers = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default=STATUS_APPLIED)
    applied_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-applied_at']
        constraints = [
            models.UniqueConstraint(fields=['user', 'job'], name='unique_user_job_application'),
        ]

    def __str__(self):
        return f'{self.user.email} -> {self.job.title} ({self.status})'


class ApplicationHistory(models.Model):
    application = models.ForeignKey(Application, on_delete=models.CASCADE, related_name='history')
    status = models.CharField(max_length=30, choices=Application.STATUS_CHOICES)
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        verbose_name_plural = 'Application history'
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f'{self.application_id}: {self.status}'


class CareerRoadmap(models.Model):
    title = models.CharField(max_length=200, unique=True)
    description = models.TextField()
    duration = models.CharField(max_length=80, default='Flexible pace')
    category = models.CharField(max_length=50, default='private')
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return self.title


class RoadmapMilestone(models.Model):
    roadmap = models.ForeignKey(CareerRoadmap, on_delete=models.CASCADE, related_name='milestones')
    title = models.CharField(max_length=200)
    description = models.TextField()
    duration = models.CharField(max_length=80, default='Self-paced')
    order = models.PositiveIntegerField(default=0)
    skills = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return f'{self.roadmap.title} · {self.title}'


class MilestoneProgress(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='milestone_progress')
    milestone = models.ForeignKey(RoadmapMilestone, on_delete=models.CASCADE, related_name='progress_records')
    completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'milestone'], name='unique_user_milestone_progress'),
        ]

    def __str__(self):
        state = 'Done' if self.completed else 'Open'
        return f'{self.user.email} - {self.milestone.title} ({state})'


class Interview(models.Model):
    MODE_VIDEO = 'video'
    MODE_PHONE = 'phone'
    MODE_ONSITE = 'onsite'
    MODE_CHOICES = [
        (MODE_VIDEO, 'Video'),
        (MODE_PHONE, 'Phone'),
        (MODE_ONSITE, 'On site'),
    ]

    STATUS_SCHEDULED = 'scheduled'
    STATUS_COMPLETED = 'completed'
    STATUS_CANCELLED = 'cancelled'
    STATUS_CHOICES = [
        (STATUS_SCHEDULED, 'Scheduled'),
        (STATUS_COMPLETED, 'Completed'),
        (STATUS_CANCELLED, 'Cancelled'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='interviews')
    application = models.ForeignKey(
        Application,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='interviews',
    )
    title = models.CharField(max_length=200)
    company_name = models.CharField(max_length=200)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    mode = models.CharField(max_length=20, choices=MODE_CHOICES, default=MODE_VIDEO)
    location = models.CharField(max_length=500, blank=True)
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_SCHEDULED)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['starts_at', 'id']

    def __str__(self):
        return f'{self.title} @ {self.company_name}'


class Notification(models.Model):
    TYPE_APPLICATION = 'application'
    TYPE_INTERVIEW = 'interview'
    TYPE_JOB_ALERT = 'job_alert'
    TYPE_GENERAL = 'general'
    TYPE_CHOICES = [
        (TYPE_APPLICATION, 'Application'),
        (TYPE_INTERVIEW, 'Interview'),
        (TYPE_JOB_ALERT, 'Job alert'),
        (TYPE_GENERAL, 'General'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='notifications')
    type = models.CharField(max_length=30, choices=TYPE_CHOICES, default=TYPE_GENERAL)
    title = models.CharField(max_length=200)
    message = models.TextField()
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f'{self.user.email}: {self.title}'


class UserSettings(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='settings')
    application_updates = models.BooleanField(default=True)
    interview_reminders = models.BooleanField(default=True)
    job_alerts = models.BooleanField(default=True)
    career_tips = models.BooleanField(default=True)
    profile_discoverable = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = 'User settings'

    def __str__(self):
        return f'Settings: {self.user.email}'
