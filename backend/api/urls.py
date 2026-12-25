from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from .phone_upload import PhoneUploadSessionView
from .views import (
    AccountMeView,
    ApplicationViewSet,
    AssistantChatView,
    AssistantStatusView,
    CareerRoadmapListView,
    ChangePasswordView,
    DashboardView,
    EmployerAgentActionView,
    EmployerAgentChatView,
    EmployerAgentInsightsView,
    EmployerAgentScreenView,
    EmployerAgentStatusView,
    EmployerAgentTTSView,
    EmployerApplicationViewSet,
    EmployerDashboardView,
    EmployerJobViewSet,
    EmployerProfileView,
    EmployerRegisterView,
    HealthView,
    InterviewRemindersView,
    InterviewViewSet,
    JobStreamView,
    JobViewSet,
    LoginView,
    LogoutView,
    MilestoneProgressView,
    NotificationViewSet,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    ProfileMeView,
    RecommendationsView,
    RegisterView,
    ResendOtpView,
    ResumeViewSet,
    SettingsView,
    VerifyOtpView,
)

router = DefaultRouter()
router.register('jobs', JobViewSet, basename='jobs')
router.register('applications', ApplicationViewSet, basename='applications')
router.register('resumes', ResumeViewSet, basename='resumes')
router.register('interviews', InterviewViewSet, basename='interviews')
router.register('notifications', NotificationViewSet, basename='notifications')

employer_router = DefaultRouter()
employer_router.register('jobs', EmployerJobViewSet, basename='employer-jobs')
employer_router.register('applications', EmployerApplicationViewSet, basename='employer-applications')

urlpatterns = [
    path('health/', HealthView.as_view(), name='health'),
    # Auth
    path('auth/login/', LoginView.as_view(), name='auth-login'),
    path('auth/refresh/', TokenRefreshView.as_view(), name='auth-refresh'),
    path('auth/logout/', LogoutView.as_view(), name='auth-logout'),
    path('auth/register/', RegisterView.as_view(), name='auth-register'),
    path('auth/employer/register/', EmployerRegisterView.as_view(), name='auth-employer-register'),
    path('auth/verify-otp/', VerifyOtpView.as_view(), name='auth-verify-otp'),
    path('auth/resend-otp/', ResendOtpView.as_view(), name='auth-resend-otp'),
    path('auth/password-reset/', PasswordResetRequestView.as_view(), name='auth-password-reset'),
    path('auth/password-reset/confirm/', PasswordResetConfirmView.as_view(), name='auth-password-reset-confirm'),
    # Account & Profile
    path('account/me/', AccountMeView.as_view(), name='account-me'),
    path('profile/me/', ProfileMeView.as_view(), name='profile-me'),
    # Dashboard & Recommendations
    path('dashboard/', DashboardView.as_view(), name='dashboard'),
    path('recommendations/', RecommendationsView.as_view(), name='recommendations'),
    # AI Career Assistant (Gemini)
    path('assistant/status/', AssistantStatusView.as_view(), name='assistant-status'),
    path('assistant/chat/', AssistantChatView.as_view(), name='assistant-chat'),
    # Career roadmaps
    path('career/roadmaps/', CareerRoadmapListView.as_view(), name='career-roadmaps'),
    path('career/progress/<int:milestone_id>/', MilestoneProgressView.as_view(), name='career-progress'),
    path('uploads/phone-session/', PhoneUploadSessionView.as_view(), name='phone-upload-session'),
    # Settings
    path('settings/', SettingsView.as_view(), name='settings'),
    path('settings/change-password/', ChangePasswordView.as_view(), name='settings-change-password'),
    # Employer portal
    path('employer/dashboard/', EmployerDashboardView.as_view(), name='employer-dashboard'),
    path('employer/profile/', EmployerProfileView.as_view(), name='employer-profile'),
    path('employer/ai-agent/status/', EmployerAgentStatusView.as_view(), name='employer-agent-status'),
    path('employer/ai-agent/insights/', EmployerAgentInsightsView.as_view(), name='employer-agent-insights'),
    path('employer/ai-agent/chat/', EmployerAgentChatView.as_view(), name='employer-agent-chat'),
    path('employer/ai-agent/action/', EmployerAgentActionView.as_view(), name='employer-agent-action'),
    path('employer/ai-agent/screen/<int:application_id>/', EmployerAgentScreenView.as_view(), name='employer-agent-screen'),
    path('employer/ai-agent/tts/', EmployerAgentTTSView.as_view(), name='employer-agent-tts'),
    path('employer/', include(employer_router.urls)),
    # Interview 24h reminders (must precede router so 'reminders' isn't matched as <pk>)
    path('interviews/reminders/', InterviewRemindersView.as_view(), name='interview-reminders'),
    path('jobs/stream/', JobStreamView.as_view(), name='jobs-stream'),
    # Main routers
    path('', include(router.urls)),
]
