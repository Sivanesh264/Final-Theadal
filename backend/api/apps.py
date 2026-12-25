import os
import sys

from django.apps import AppConfig


class ApiConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'api'
    verbose_name = 'Theadal API'

    def ready(self):
        if 'test' in sys.argv or 'makemigrations' in sys.argv or 'migrate' in sys.argv:
            return
        if os.environ.get('RUN_MAIN') == 'true' or 'runserver' not in sys.argv:
            from .live_jobs import start_auto_sync_loop
            start_auto_sync_loop()
