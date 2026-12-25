from rest_framework import serializers

from .models import (
    Application,
    ApplicationHistory,
    CandidateProfile,
    CareerRoadmap,
    Company,
    EducationEntry,
    ExperienceEntry,
    Interview,
    Job,
    Notification,
    Resume,
    RoadmapMilestone,
    Skill,
    User,
    UserSettings,
)
from .utils import compute_job_match, normalize_url, validate_photo_upload, validate_resume_upload


def _build_file_url(file_field, request):
    if not file_field:
        return None
    try:
        url = file_field.url
    except ValueError:
        return None
    if request is not None:
        return request.build_absolute_uri(url)
    return url


def _decimal_to_number(value):
    if value is None:
        return None
    number = float(value)
    return int(number) if number.is_integer() else number


def _resume_summary(resume, request):
    if resume is None:
        return None
    return {
        'id': resume.id,
        'title': resume.title,
        'file_url': _build_file_url(resume.file, request),
        'content': resume.content or {},
    }


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = (
            'id',
            'email',
            'first_name',
            'last_name',
            'account_type',
            'is_email_verified',
            'date_joined',
        )
        read_only_fields = fields


class SkillSerializer(serializers.ModelSerializer):
    class Meta:
        model = Skill
        fields = ('id', 'name')


class EducationEntrySerializer(serializers.ModelSerializer):
    start_year = serializers.IntegerField(required=False, allow_null=True, min_value=1950, max_value=2100)
    end_year = serializers.IntegerField(required=False, allow_null=True, min_value=1950, max_value=2100)

    class Meta:
        model = EducationEntry
        fields = ('id', 'institution', 'qualification', 'field_of_study', 'start_year', 'end_year', 'description')

    def to_internal_value(self, data):
        mutable = dict(data)
        for key in ('start_year', 'end_year'):
            if mutable.get(key) in ('', None):
                mutable[key] = None
        return super().to_internal_value(mutable)


class ExperienceEntrySerializer(serializers.ModelSerializer):
    start_date = serializers.DateField(required=False, allow_null=True)
    end_date = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = ExperienceEntry
        fields = ('id', 'company', 'title', 'location', 'start_date', 'end_date', 'is_current', 'description')

    def to_internal_value(self, data):
        mutable = dict(data)
        for key in ('start_date', 'end_date'):
            if mutable.get(key) in ('', None):
                mutable[key] = None
        if mutable.get('is_current'):
            mutable['end_date'] = None
        return super().to_internal_value(mutable)


class CandidateProfileSerializer(serializers.ModelSerializer):
    skills = SkillSerializer(many=True, read_only=True)
    education = EducationEntrySerializer(many=True, read_only=True)
    experience = ExperienceEntrySerializer(many=True, read_only=True)
    years_experience = serializers.SerializerMethodField()

    class Meta:
        model = CandidateProfile
        fields = (
            'first_name',
            'last_name',
            'phone',
            'city',
            'country',
            'headline',
            'summary',
            'years_experience',
            'education_level',
            'linkedin_url',
            'portfolio_url',
            'skills',
            'education',
            'experience',
        )

    def get_years_experience(self, obj):
        return _decimal_to_number(obj.years_experience) or 0


class CandidateProfileUpdateSerializer(serializers.ModelSerializer):
    linkedin_url = serializers.CharField(required=False, allow_blank=True, max_length=500)
    portfolio_url = serializers.CharField(required=False, allow_blank=True, max_length=500)
    years_experience = serializers.DecimalField(
        max_digits=4,
        decimal_places=1,
        required=False,
        min_value=0,
        max_value=70,
    )
    skills = serializers.ListField(required=False)
    education = EducationEntrySerializer(many=True, required=False)
    experience = ExperienceEntrySerializer(many=True, required=False)

    class Meta:
        model = CandidateProfile
        fields = (
            'first_name',
            'last_name',
            'phone',
            'city',
            'country',
            'headline',
            'summary',
            'years_experience',
            'education_level',
            'linkedin_url',
            'portfolio_url',
            'skills',
            'education',
            'experience',
        )

    def validate_linkedin_url(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        normalized = normalize_url(cleaned)
        if not normalized:
            raise serializers.ValidationError('Enter a valid LinkedIn URL.')
        return normalized

    def validate_portfolio_url(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        normalized = normalize_url(cleaned)
        if not normalized:
            raise serializers.ValidationError('Enter a valid website URL.')
        return normalized

    def update(self, instance, validated_data):
        skills = validated_data.pop('skills', None)
        education_data = validated_data.pop('education', None)
        experience_data = validated_data.pop('experience', None)

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()

        # Keep user's display name in sync with profile edits.
        user = instance.user
        name_changed = False
        if 'first_name' in validated_data and user.first_name != instance.first_name:
            user.first_name = instance.first_name
            name_changed = True
        if 'last_name' in validated_data and user.last_name != instance.last_name:
            user.last_name = instance.last_name
            name_changed = True
        if name_changed:
            user.save(update_fields=['first_name', 'last_name'])

        if skills is not None:
            instance.skills.set(Skill.sync_list(skills))

        if education_data is not None:
            instance.education.all().delete()
            for entry in education_data:
                if any(str(v or '').strip() for k, v in entry.items() if k != 'id'):
                    EducationEntry.objects.create(profile=instance, **entry)

        if experience_data is not None:
            instance.experience.all().delete()
            for entry in experience_data:
                if any(str(v or '').strip() for k, v in entry.items() if k not in ('id', 'is_current')):
                    ExperienceEntry.objects.create(profile=instance, **entry)

        return instance


class CompanySerializer(serializers.ModelSerializer):
    website = serializers.CharField(required=False, allow_blank=True, max_length=500)
    logo_url = serializers.CharField(required=False, allow_blank=True, max_length=500)

    class Meta:
        model = Company
        fields = (
            'id',
            'name',
            'website',
            'industry',
            'description',
            'logo_url',
            'contact_phone',
            'city',
            'country',
        )
        read_only_fields = ('id',)

    def validate_website(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        normalized = normalize_url(cleaned)
        if not normalized:
            raise serializers.ValidationError('Enter a valid company website, such as company.com.')
        return normalized

    def validate_logo_url(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        normalized = normalize_url(cleaned)
        if not normalized:
            raise serializers.ValidationError('Enter a valid logo URL.')
        return normalized


class JobSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    job_type_display = serializers.CharField(source='get_job_type_display', read_only=True)
    experience_level_display = serializers.CharField(source='get_experience_level_display', read_only=True)
    company_name = serializers.CharField(read_only=True)
    company_description = serializers.SerializerMethodField()
    company_website = serializers.SerializerMethodField()
    company_logo_url = serializers.SerializerMethodField()
    skills = SkillSerializer(many=True, read_only=True)
    salary_min = serializers.SerializerMethodField()
    salary_max = serializers.SerializerMethodField()
    is_saved = serializers.SerializerMethodField()

    class Meta:
        model = Job
        fields = (
            'id',
            'title',
            'category',
            'category_display',
            'company_name',
            'company_description',
            'company_website',
            'company_logo_url',
            'job_type',
            'job_type_display',
            'experience_level',
            'experience_level_display',
            'industry',
            'city',
            'country',
            'salary_min',
            'salary_max',
            'salary_currency',
            'description',
            'qualifications',
            'application_questions',
            'skills',
            'application_deadline',
            'application_url',
            'source_name',
            'is_active',
            'is_saved',
            'created_at',
        )

    def get_company_description(self, obj):
        return obj.company.description if obj.company_id else ''

    def get_company_website(self, obj):
        return obj.company.website if obj.company_id else ''

    def get_company_logo_url(self, obj):
        return obj.company.logo_url if obj.company_id else ''

    def get_salary_min(self, obj):
        return _decimal_to_number(obj.salary_min)

    def get_salary_max(self, obj):
        return _decimal_to_number(obj.salary_max)

    def get_is_saved(self, obj):
        saved_ids = self.context.get('saved_job_ids')
        if saved_ids is not None:
            return obj.id in saved_ids
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return obj.saved_by.filter(user=request.user).exists()
        return False


class SkillNamesField(serializers.ListField):
    def to_representation(self, value):
        if hasattr(value, 'all'):
            return [skill.name for skill in value.all()]
        return super().to_representation(value)


class EmployerJobSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    job_type_display = serializers.CharField(source='get_job_type_display', read_only=True)
    experience_level_display = serializers.CharField(source='get_experience_level_display', read_only=True)
    skills = SkillNamesField(child=serializers.CharField(max_length=100), required=False)
    application_questions = serializers.ListField(
        child=serializers.CharField(max_length=300),
        required=False,
        max_length=10,
    )
    application_url = serializers.CharField(required=False, allow_blank=True, max_length=500)
    salary_min = serializers.DecimalField(max_digits=12, decimal_places=0, required=False, allow_null=True, min_value=0)
    salary_max = serializers.DecimalField(max_digits=12, decimal_places=0, required=False, allow_null=True, min_value=0)
    application_deadline = serializers.DateField(required=False, allow_null=True)
    applications_count = serializers.SerializerMethodField()

    class Meta:
        model = Job
        fields = (
            'id',
            'title',
            'category',
            'category_display',
            'job_type',
            'job_type_display',
            'experience_level',
            'experience_level_display',
            'industry',
            'city',
            'country',
            'salary_min',
            'salary_max',
            'salary_currency',
            'description',
            'qualifications',
            'application_questions',
            'skills',
            'application_deadline',
            'application_url',
            'source_name',
            'is_active',
            'applications_count',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('id', 'source_name', 'applications_count', 'created_at', 'updated_at')

    def to_internal_value(self, data):
        mutable = dict(data)
        for key in ('salary_min', 'salary_max', 'application_deadline'):
            if mutable.get(key) == '':
                mutable[key] = None
        return super().to_internal_value(mutable)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # EmployerJobFormPage expects skills as an array of plain strings.
        data['skills'] = [skill.name for skill in instance.skills.all()]
        data['salary_min'] = _decimal_to_number(instance.salary_min)
        data['salary_max'] = _decimal_to_number(instance.salary_max)
        return data

    def get_applications_count(self, obj):
        annotated = getattr(obj, 'applications_count_val', None)
        if annotated is not None:
            return annotated
        return obj.applications.exclude(status=Application.STATUS_WITHDRAWN).count()

    def validate_category(self, value):
        if value not in (Job.CATEGORY_PRIVATE, Job.CATEGORY_FOREIGN):
            raise serializers.ValidationError('Employers can post private sector or international vacancies.')
        return value

    def validate_application_url(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        normalized = normalize_url(cleaned)
        if not normalized:
            raise serializers.ValidationError('Enter a valid external application URL.')
        return normalized

    def validate(self, attrs):
        salary_min = attrs.get('salary_min', getattr(self.instance, 'salary_min', None))
        salary_max = attrs.get('salary_max', getattr(self.instance, 'salary_max', None))
        if salary_min is not None and salary_max is not None and salary_max < salary_min:
            raise serializers.ValidationError({'salary_max': 'Maximum salary must be at least the minimum salary.'})
        return attrs

    def create(self, validated_data):
        skills = validated_data.pop('skills', [])
        questions = [q.strip() for q in validated_data.pop('application_questions', []) if q.strip()][:10]
        job = Job.objects.create(
            application_questions=questions,
            source_name=Job.EMPLOYER_SOURCE_NAME,
            **validated_data,
        )
        if skills:
            job.skills.set(Skill.sync_list(skills))
        return job

    def update(self, instance, validated_data):
        skills = validated_data.pop('skills', None)
        if 'application_questions' in validated_data:
            questions = [q.strip() for q in validated_data.pop('application_questions') if q.strip()][:10]
            instance.application_questions = questions
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        if skills is not None:
            instance.skills.set(Skill.sync_list(skills))
        return instance


class ResumeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Resume
        fields = ('id', 'title', 'template', 'content', 'file', 'photo', 'created_at', 'updated_at')
        read_only_fields = ('id', 'created_at', 'updated_at')

    def validate_file(self, value):
        if value:
            error = validate_resume_upload(value)
            if error:
                raise serializers.ValidationError(error)
        return value

    def validate_photo(self, value):
        if value:
            error = validate_photo_upload(value)
            if error:
                raise serializers.ValidationError(error)
        return value

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        data['file'] = _build_file_url(instance.file, request)
        data['photo'] = _build_file_url(instance.photo, request)
        data['content'] = instance.content or {}
        return data


class ApplicationHistorySerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = ApplicationHistory
        fields = ('id', 'status', 'status_display', 'note', 'created_at')


class ApplicationSerializer(serializers.ModelSerializer):
    job_title = serializers.CharField(source='job.title', read_only=True)
    company_name = serializers.CharField(source='job.company_name', read_only=True)
    application_url = serializers.CharField(source='job.application_url', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    resume_details = serializers.SerializerMethodField()
    history = ApplicationHistorySerializer(many=True, read_only=True)

    class Meta:
        model = Application
        fields = (
            'id',
            'job',
            'job_title',
            'company_name',
            'application_url',
            'status',
            'status_display',
            'applied_at',
            'updated_at',
            'applicant_name',
            'applicant_phone',
            'cover_letter',
            'answers',
            'resume',
            'resume_details',
            'history',
        )
        read_only_fields = fields

    def get_resume_details(self, obj):
        return _resume_summary(obj.resume, self.context.get('request'))


class EmployerApplicationSerializer(serializers.ModelSerializer):
    job_title = serializers.CharField(source='job.title', read_only=True)
    job_category = serializers.CharField(source='job.category', read_only=True)
    job_city = serializers.CharField(source='job.city', read_only=True)
    job_country = serializers.CharField(source='job.country', read_only=True)
    job_experience_level = serializers.CharField(source='job.experience_level', read_only=True)
    job_is_active = serializers.BooleanField(source='job.is_active', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    candidate = serializers.SerializerMethodField()
    match = serializers.SerializerMethodField()
    resume_details = serializers.SerializerMethodField()

    class Meta:
        model = Application
        fields = (
            'id',
            'job',
            'job_title',
            'job_category',
            'job_city',
            'job_country',
            'job_experience_level',
            'job_is_active',
            'status',
            'status_display',
            'applied_at',
            'updated_at',
            'cover_letter',
            'answers',
            'candidate',
            'match',
            'resume_details',
        )
        read_only_fields = fields

    def _get_match(self, obj):
        cache = self.context.get('match_cache')
        if cache is not None and obj.id in cache:
            return cache[obj.id]
        profile = getattr(obj.user, 'profile', None)
        if profile is None:
            return {
                'score': 0,
                'reasons': ['Candidate profile details are still being completed.'],
                'matched_skills': [],
                'missing_skills': [s.name for s in obj.job.skills.all()][:5],
            }
        computed = compute_job_match(profile, obj.job)
        if cache is not None:
            cache[obj.id] = computed
        return computed

    def get_candidate(self, obj):
        profile = getattr(obj.user, 'profile', None)
        name = obj.applicant_name or obj.user.full_name
        phone = obj.applicant_phone or (profile.phone if profile else '')
        skills = [s.name for s in profile.skills.all()] if profile else []
        years_exp = _decimal_to_number(profile.years_experience) if profile else 0
        education = [
            {
                'qualification': e.qualification,
                'field_of_study': e.field_of_study,
                'institution': e.institution,
                'end_year': e.end_year,
            }
            for e in (profile.education.all()[:3] if profile else [])
        ]
        experience = [
            {
                'title': e.title,
                'company': e.company,
                'is_current': e.is_current,
            }
            for e in (profile.experience.all()[:3] if profile else [])
        ]
        return {
            'name': name,
            'email': obj.user.email,
            'phone': phone,
            'headline': profile.headline if profile else '',
            'summary': profile.summary if profile else '',
            'city': profile.city if profile else '',
            'country': profile.country if profile else '',
            'years_experience': years_exp or 0,
            'education_level': profile.education_level if profile else '',
            'skills': skills,
            'education': education,
            'experience': experience,
        }

    def get_match(self, obj):
        return self._get_match(obj)

    def get_resume_details(self, obj):
        return _resume_summary(obj.resume, self.context.get('request'))


class RoadmapMilestoneSerializer(serializers.ModelSerializer):
    completed = serializers.SerializerMethodField()

    class Meta:
        model = RoadmapMilestone
        fields = ('id', 'title', 'description', 'duration', 'order', 'skills', 'completed')

    def get_completed(self, obj):
        completed_ids = self.context.get('completed_milestone_ids', set())
        return obj.id in completed_ids


class CareerRoadmapSerializer(serializers.ModelSerializer):
    milestones = RoadmapMilestoneSerializer(many=True, read_only=True)

    class Meta:
        model = CareerRoadmap
        fields = ('id', 'title', 'description', 'duration', 'category', 'order', 'milestones')


class InterviewSerializer(serializers.ModelSerializer):
    mode_display = serializers.CharField(source='get_mode_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    job_title = serializers.SerializerMethodField()

    class Meta:
        model = Interview
        fields = (
            'id',
            'application',
            'job_title',
            'title',
            'company_name',
            'starts_at',
            'ends_at',
            'mode',
            'mode_display',
            'location',
            'notes',
            'status',
            'status_display',
        )
        read_only_fields = ('id', 'job_title', 'mode_display', 'status_display')

    def get_job_title(self, obj):
        if obj.application_id:
            return obj.application.job.title
        return ''

    def validate_application(self, value):
        if value is not None:
            request = self.context.get('request')
            if request and value.user_id != request.user.id:
                raise serializers.ValidationError('You can only link your own applications.')
        return value

    def validate(self, attrs):
        starts_at = attrs.get('starts_at', getattr(self.instance, 'starts_at', None))
        ends_at = attrs.get('ends_at', getattr(self.instance, 'ends_at', None))
        if starts_at and ends_at and ends_at <= starts_at:
            raise serializers.ValidationError({'ends_at': 'End time must be after the start time.'})
        return attrs


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ('id', 'type', 'title', 'message', 'is_read', 'created_at')
        read_only_fields = ('id', 'type', 'title', 'message', 'created_at')


class UserSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserSettings
        fields = (
            'application_updates',
            'interview_reminders',
            'job_alerts',
            'career_tips',
            'profile_discoverable',
        )
