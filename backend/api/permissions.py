from rest_framework.permissions import BasePermission


class IsJobSeeker(BasePermission):
    message = 'Only job seeker accounts can perform this action.'

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.account_type == 'job_seeker'
        )


class IsEmployer(BasePermission):
    message = 'Only employer accounts can access the recruiter workspace.'

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.account_type == 'employer'
        )
