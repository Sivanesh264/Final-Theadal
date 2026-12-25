"""Upload a resume from a phone by scanning a QR code shown on the computer.

The link holds a signed, short-lived, single-use token. The "used" marker lives in
Django's cache, which suits a single server process (use a shared cache otherwise).
"""

import os
import secrets
import socket

from django.core import signing
from django.core.cache import cache
from django.http import HttpResponse
from django.utils.html import escape
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Resume, User
from .serializers import ResumeSerializer
from .utils import validate_resume_upload

SALT = 'theadal.phone-upload'
MAX_AGE = 10 * 60


def _read_token(token):
    try:
        return signing.loads(token, salt=SALT, max_age=MAX_AGE)
    except signing.BadSignature:
        return None


def _lan_ips():
    """This computer's network addresses, most likely one first. No data is sent."""
    found = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(('10.255.255.255', 1))
            found.append(probe.getsockname()[0])
        except OSError:
            pass
    try:
        found += socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        pass
    return [ip for ip in dict.fromkeys(found) if not ip.startswith(('127.', '169.254.', '0.'))]


class PhoneUploadSessionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        token = signing.dumps({'u': request.user.pk, 'n': secrets.token_urlsafe(8)}, salt=SALT)
        return Response({
            'token': token,
            'path': f'/mobile-upload/{token}/',
            'lan_ips': _lan_ips(),
            'public_base': os.getenv('PUBLIC_UPLOAD_BASE_URL', '').rstrip('/'),
        })

    def get(self, request):
        data = _read_token(request.query_params.get('token', ''))
        if not data or data['u'] != request.user.pk:
            return Response({'status': 'expired'})
        resume = Resume.objects.filter(pk=cache.get(f"phone-upload:{data['n']}") or 0, user=request.user).first()
        if not resume:
            opened = cache.get(f"phone-opened:{data['n']}")
            return Response({'status': 'opened' if opened else 'waiting'})
        return Response({'status': 'uploaded', 'resume': ResumeSerializer(resume, context={'request': request}).data})


def _page(message, form=False, status=200):
    fields = (
        '<form method="post" enctype="multipart/form-data">'
        '<input type="file" name="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required>'
        '<button type="submit">Upload</button></form>'
    ) if form else ''
    html = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Theadal upload</title><style>'
        'body{font-family:system-ui,sans-serif;background:#1A120E;color:#F7F1E8;margin:0;padding:32px 20px}'
        'main{max-width:420px;margin:auto}input,button{width:100%;box-sizing:border-box;font-size:16px;margin-top:16px}'
        'input{padding:14px;border:1px dashed #D5C4AE;border-radius:12px}'
        'button{padding:14px;border:0;border-radius:999px;background:#D5C4AE;color:#1A120E;font-weight:700}'
        f'</style></head><body><main><h1>Theadal</h1><p>{escape(message)}</p>{fields}</main></body></html>'
    )
    response = HttpResponse(html, status=status)
    response['Cache-Control'] = 'no-store'
    response['Referrer-Policy'] = 'no-referrer'
    return response


class PhoneUploadPageView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    parser_classes = [MultiPartParser, FormParser]

    prompt = 'Choose your resume (PDF, DOC or DOCX, up to 10 MB).'
    closed = 'This link has expired or was already used. Create a new QR code on your computer.'

    def _session(self, token):
        data = _read_token(token)
        if not data or cache.get(f"phone-upload:{data['n']}") is not None:
            return None
        return data

    def get(self, request, token):
        data = self._session(token)
        if not data:
            return _page(self.closed, status=410)
        # ?check=1 is the computer testing the link, not a phone opening it.
        if not request.query_params.get('check'):
            cache.set(f"phone-opened:{data['n']}", True, MAX_AGE)
        return _page(self.prompt, form=True)

    def post(self, request, token):
        data = self._session(token)
        user = data and User.objects.filter(pk=data['u'], is_active=True).first()
        if not user:
            return _page(self.closed, status=410)
        upload = request.FILES.get('file')
        error = validate_resume_upload(upload) if upload else 'Choose a resume file first.'
        if error:
            return _page(error, form=True, status=400)
        key = f"phone-upload:{data['n']}"
        if not cache.add(key, 0, MAX_AGE):
            return _page(self.closed, status=410)
        try:
            resume = Resume.objects.create(user=user, title=upload.name.rsplit('.', 1)[0][:200], file=upload)
        except Exception:
            cache.delete(key)
            raise
        cache.set(key, resume.pk, MAX_AGE)
        return _page('Uploaded. You can go back to your computer now.')
