from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import (
    Application,
    ApplicationHistory,
    CandidateProfile,
    CareerRoadmap,
    Company,
    EducationEntry,
    EmailOTP,
    ExperienceEntry,
    Interview,
    Job,
    MilestoneProgress,
    Notification,
    Resume,
    RoadmapMilestone,
    SavedJob,
    Skill,
    User,
    UserSettings,
)


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    ordering = ('-date_joined',)
    list_display = ('email', 'first_name', 'last_name', 'account_type', 'is_email_verified', 'is_staff')
    list_filter = ('account_type', 'is_email_verified', 'is_staff', 'is_active')
    search_fields = ('email', 'first_name', 'last_name')
    fieldsets = (
        (None, {'fields': ('email', 'password')}),
        ('Personal info', {'fields': ('first_name', 'last_name', 'account_type', 'is_email_verified')}),
        ('Permissions', {'fields': ('is_active', 'is_staff', 'is_superuser', 'groups', 'user_permissions')}),
        ('Dates', {'fields': ('last_login', 'date_joined')}),
    )
    add_fieldsets = (
        (None, {
            'classes': ('wide',),
            'fields': ('email', 'first_name', 'last_name', 'account_type', 'is_email_verified', 'password1', 'password2'),
        }),
    )


class EducationInline(admin.TabularInline):
    model = EducationEntry
    extra = 0


class ExperienceInline(admin.TabularInline):
    model = ExperienceEntry
    extra = 0


@admin.register(CandidateProfile)
class CandidateProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'headline', 'city', 'country', 'years_experience', 'updated_at')
    search_fields = ('user__email', 'first_name', 'last_name', 'headline', 'city')
    filter_horizontal = ('skills',)
    inlines = (EducationInline, ExperienceInline)


@admin.register(Company)
class CompanyAdmin(admin.ModelAdmin):
    list_display = ('name', 'industry', 'city', 'country', 'owner', 'created_at')
    search_fields = ('name', 'industry', 'city', 'owner__email')


@admin.register(Job)
class JobAdmin(admin.ModelAdmin):
    list_display = ('title', 'company_name', 'category', 'job_type', 'experience_level', 'city', 'country', 'source_name', 'is_active', 'created_at')
    list_filter = ('category', 'job_type', 'experience_level', 'is_active', 'source_name')
    search_fields = ('title', 'company__name', 'company_name_override', 'industry', 'city', 'country')
    filter_horizontal = ('skills',)


class ApplicationHistoryInline(admin.TabularInline):
    model = ApplicationHistory
    extra = 0
    readonly_fields = ('created_at',)


@admin.register(Application)
class ApplicationAdmin(admin.ModelAdmin):
    list_display = ('user', 'job', 'status', 'applied_at', 'updated_at')
    list_filter = ('status',)
    search_fields = ('user__email', 'applicant_name', 'job__title')
    inlines = (ApplicationHistoryInline,)


class RoadmapMilestoneInline(admin.TabularInline):
    model = RoadmapMilestone
    extra = 0


@admin.register(CareerRoadmap)
class CareerRoadmapAdmin(admin.ModelAdmin):
    list_display = ('title', 'category', 'duration', 'order')
    inlines = (RoadmapMilestoneInline,)


@admin.register(Resume)
class ResumeAdmin(admin.ModelAdmin):
    list_display = ('title', 'user', 'template', 'updated_at')
    list_filter = ('template',)
    search_fields = ('title', 'user__email')


@admin.register(Interview)
class InterviewAdmin(admin.ModelAdmin):
    list_display = ('title', 'company_name', 'user', 'mode', 'status', 'starts_at')
    list_filter = ('mode', 'status')
    search_fields = ('title', 'company_name', 'user__email')


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ('title', 'user', 'type', 'is_read', 'created_at')
    list_filter = ('type', 'is_read')
    search_fields = ('title', 'message', 'user__email')


admin.site.register(Skill)
admin.site.register(SavedJob)
admin.site.register(EmailOTP)
admin.site.register(MilestoneProgress)
admin.site.register(UserSettings)
