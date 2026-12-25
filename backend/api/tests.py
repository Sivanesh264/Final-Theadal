import json
from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from api.models import CareerRoadmap, EmailOTP, Job, User


class TheadalBackendAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_data')

    def setUp(self):
        self.client = APIClient()

    def _login(self, email, password='Theadal@2026'):
        res = self.client.post('/api/auth/login/', {'email': email, 'password': password}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {res.data["access"]}')
        return res.data

    def test_health_endpoint(self):
        res = self.client.get('/api/health/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['database'], 'connected')

    def test_register_verify_otp_and_logout(self):
        reg = self.client.post('/api/auth/register/', {
            'first_name': 'Priya',
            'last_name': 'Sharma',
            'email': 'priya.new@example.com',
            'password': 'StrongPassword123',
            'country': 'India',
        }, format='json')
        self.assertEqual(reg.status_code, 201, reg.data)

        # Unverified login rejected
        blocked = self.client.post('/api/auth/login/', {
            'email': 'priya.new@example.com',
            'password': 'StrongPassword123',
        }, format='json')
        self.assertEqual(blocked.status_code, 403)

        otp = EmailOTP.objects.get(user__email='priya.new@example.com', is_used=False)
        verified = self.client.post('/api/auth/verify-otp/', {
            'email': 'priya.new@example.com',
            'code': otp.code,
        }, format='json')
        self.assertEqual(verified.status_code, 200, verified.data)
        self.assertIn('access', verified.data)
        self.assertEqual(verified.data['user']['account_type'], 'job_seeker')

        logout = self.client.post('/api/auth/logout/', {'refresh': verified.data['refresh']}, format='json')
        self.assertEqual(logout.status_code, 200)

    def test_public_jobs_filter_and_search(self):
        res = self.client.get('/api/jobs/?category=foreign&location=Germany')
        self.assertEqual(res.status_code, 200)
        self.assertGreaterEqual(res.data['count'], 2)
        for job in res.data['results']:
            self.assertEqual(job['category'], 'foreign')
            self.assertEqual(job['country'], 'Germany')

        gov = self.client.get('/api/jobs/?category=government&search=SSC')
        self.assertEqual(gov.status_code, 200)
        self.assertGreaterEqual(gov.data['count'], 1)

    def test_dashboard_recommendations_and_profile(self):
        self._login('ananya.rao@example.com')

        dash = self.client.get('/api/dashboard/')
        self.assertEqual(dash.status_code, 200)
        self.assertGreater(dash.data['profile_completion'], 50)
        self.assertIn('recommended_jobs', dash.data)
        self.assertGreaterEqual(dash.data['application_counts']['total'], 1)

        recs = self.client.get('/api/recommendations/')
        self.assertEqual(recs.status_code, 200)
        self.assertIsInstance(recs.data, list)
        self.assertGreater(len(recs.data), 0)
        self.assertIn('score', recs.data[0])
        self.assertIn('job', recs.data[0])

        patch = self.client.patch('/api/profile/me/', {
            'headline': 'Senior Full Stack Engineer',
            'skills': ['React', 'TypeScript', 'Django', 'AWS'],
        }, format='json')
        self.assertEqual(patch.status_code, 200)
        self.assertEqual(patch.data['profile']['headline'], 'Senior Full Stack Engineer')

    def test_save_and_apply_with_resume_upload(self):
        self._login('ananya.rao@example.com')
        job = Job.objects.get(title='Data Analyst', company__name='Kaveri Systems')

        save_res = self.client.post(f'/api/jobs/{job.id}/save/')
        self.assertEqual(save_res.status_code, 200)
        self.assertTrue(save_res.data['saved'])

        unsave_res = self.client.post(f'/api/jobs/{job.id}/save/')
        self.assertEqual(unsave_res.status_code, 200)
        self.assertFalse(unsave_res.data['saved'])

        fake_pdf = SimpleUploadedFile('ananya_cv.pdf', b'%PDF-1.4 sample resume', content_type='application/pdf')
        apply_res = self.client.post(f'/api/jobs/{job.id}/apply/', {
            'applicant_name': 'Ananya Rao',
            'phone': '+91 98450 11223',
            'cover_letter': 'Excited to apply for the Data Analyst role.',
            'answers': json.dumps(['Analyzed user onboarding drop-off and lifted activation by 12%.']),
            'resume_file': fake_pdf,
        }, format='multipart')
        self.assertEqual(apply_res.status_code, 201, apply_res.data)
        self.assertEqual(apply_res.data['job'], job.id)
        self.assertEqual(len(apply_res.data['answers']), 1)

        # Withdraw application
        app_id = apply_res.data['id']
        withdraw = self.client.patch(f'/api/applications/{app_id}/', {'status': 'withdrawn'}, format='json')
        self.assertEqual(withdraw.status_code, 200)
        self.assertEqual(withdraw.data['status'], 'withdrawn')

    def test_roadmaps_interviews_notifications_and_settings(self):
        self._login('ananya.rao@example.com')

        roadmaps = self.client.get('/api/career/roadmaps/')
        self.assertEqual(roadmaps.status_code, 200)
        self.assertEqual(len(roadmaps.data), 4)
        ms_id = roadmaps.data[0]['milestones'][-1]['id']
        prog = self.client.patch(f'/api/career/progress/{ms_id}/', {'completed': True}, format='json')
        self.assertEqual(prog.status_code, 200)
        self.assertTrue(prog.data['completed'])

        start = timezone.now() + timedelta(days=3)
        iv = self.client.post('/api/interviews/', {
            'title': 'Portfolio Review',
            'company_name': 'Madurai Digital Craft',
            'starts_at': start.isoformat(),
            'ends_at': (start + timedelta(minutes=45)).isoformat(),
            'mode': 'video',
            'location': 'https://meet.example.com/portfolio',
            'notes': 'Bring two case studies.',
        }, format='json')
        self.assertEqual(iv.status_code, 201, iv.data)
        iv_del = self.client.delete(f'/api/interviews/{iv.data["id"]}/')
        self.assertEqual(iv_del.status_code, 204)

        mark_all = self.client.post('/api/notifications/mark-all-read/')
        self.assertEqual(mark_all.status_code, 200)

        settings_res = self.client.patch('/api/settings/', {'job_alerts': False}, format='json')
        self.assertEqual(settings_res.status_code, 200)
        self.assertFalse(settings_res.data['job_alerts'])

    def test_employer_portal_flow(self):
        self._login('hr@kaveritech.example')

        dash = self.client.get('/api/employer/dashboard/')
        self.assertEqual(dash.status_code, 200)
        self.assertGreaterEqual(dash.data['vacancies_total'], 4)
        self.assertGreaterEqual(dash.data['applications_total'], 2)

        create_job = self.client.post('/api/employer/jobs/', {
            'title': 'Staff Frontend Architect',
            'category': 'private',
            'job_type': 'full_time',
            'experience_level': 'lead',
            'industry': 'Technology',
            'city': 'Bengaluru',
            'country': 'India',
            'salary_min': 2800000,
            'salary_max': 3800000,
            'salary_currency': 'INR',
            'description': 'Architect our web platform across design systems, micro-frontends, and runtime performance.',
            'qualifications': '7+ years in frontend architecture.',
            'skills': ['React', 'TypeScript', 'CSS'],
            'application_questions': ['Describe a large frontend migration you led.'],
            'is_active': True,
        }, format='json')
        self.assertEqual(create_job.status_code, 201, create_job.data)
        # EmployerJobSerializer must return skills as plain string array for EmployerJobFormPage
        self.assertCountEqual(create_job.data['skills'], ['React', 'TypeScript', 'CSS'])
        self.assertEqual(create_job.data['source_name'], Job.EMPLOYER_SOURCE_NAME)

        apps = self.client.get('/api/employer/applications/')
        self.assertEqual(apps.status_code, 200)
        self.assertGreaterEqual(len(apps.data), 2)
        target_app = next(a for a in apps.data if a['status'] == 'applied')
        upd = self.client.patch(f'/api/employer/applications/{target_app["id"]}/', {'status': 'shortlisted'}, format='json')
        self.assertEqual(upd.status_code, 200, upd.data)
        self.assertEqual(upd.data['status'], 'shortlisted')

        profile_upd = self.client.patch('/api/employer/profile/', {'website': 'kaverisystems.example'}, format='json')
        self.assertEqual(profile_upd.status_code, 200)
        self.assertEqual(profile_upd.data['website'], 'https://kaverisystems.example')

    def test_employer_schedule_interview_post_allowed(self):
        self._login('hr@kaveritech.example')
        apps = self.client.get('/api/employer/applications/')
        self.assertEqual(apps.status_code, 200)
        target_app = apps.data[0]

        # Direct POST creation on employer applications remains disallowed
        direct_post = self.client.post('/api/employer/applications/', {}, format='json')
        self.assertEqual(direct_post.status_code, 405)

        start = timezone.now() + timedelta(days=2)
        end = start + timedelta(hours=1)
        sched = self.client.post(f'/api/employer/applications/{target_app["id"]}/schedule-interview/', {
            'title': 'Technical Panel Round',
            'starts_at': start.isoformat(),
            'ends_at': end.isoformat(),
            'mode': 'video',
            'location': 'https://meet.example.com/tech',
            'notes': 'Please join 5 minutes early.',
        }, format='json')
        self.assertEqual(sched.status_code, 201, sched.data)
        self.assertEqual(sched.data['title'], 'Technical Panel Round')
        self.assertEqual(sched.data['application'], target_app['id'])

    def test_job_seeker_cannot_access_employer_endpoints(self):
        self._login('ananya.rao@example.com')
        res = self.client.get('/api/employer/dashboard/')
        self.assertEqual(res.status_code, 403)

    @override_settings(GEMINI_API_KEY='')
    def test_assistant_unconfigured_fallback(self):
        status_res = self.client.get('/api/assistant/status/')
        self.assertEqual(status_res.status_code, 200)
        self.assertFalse(status_res.data['configured'])
        self.assertEqual(status_res.data['provider'], 'gemini')

        bad = self.client.post('/api/assistant/chat/', {'message': '   '}, format='json')
        self.assertEqual(bad.status_code, 400)

        res = self.client.post('/api/assistant/chat/', {'message': 'Show foreign jobs in Germany'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['ai_powered'])
        self.assertGreaterEqual(len(res.data['jobs']), 2)

    @override_settings(GEMINI_API_KEY='test-secret-key', GEMINI_MODEL='gemini-3.5-flash-lite')
    def test_assistant_gemini_mocked_reply(self):
        self._login('ananya.rao@example.com')
        mock_response = MagicMock()
        mock_response.read.return_value = json.dumps({
            'candidates': [{
                'content': {
                    'parts': [{'text': 'Your React and Django skills align strongly with Frontend Engineer (React).'}]
                }
            }]
        }).encode('utf-8')
        mock_response.__enter__.return_value = mock_response

        with patch('api.gemini.urllib.request.urlopen', return_value=mock_response) as mock_open:
            status_res = self.client.get('/api/assistant/status/')
            self.assertTrue(status_res.data['configured'])
            res = self.client.post('/api/assistant/chat/', {
                'message': 'Find jobs that match my skills',
                'history': [{'from': 'user', 'text': 'Hi'}],
            }, format='json')

        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['ai_powered'])
        self.assertEqual(res.data['provider'], 'gemini')
        self.assertIn('React', res.data['reply'])
        self.assertGreaterEqual(len(res.data['jobs']), 1)

        sent_req = mock_open.call_args[0][0]
        self.assertEqual(sent_req.get_header('X-goog-api-key'), 'test-secret-key')
        self.assertNotIn('test-secret-key', sent_req.full_url)
        sent_payload = json.loads(sent_req.data.decode('utf-8'))
        self.assertEqual(len(sent_payload['contents']), 2)
        self.assertIn('Ananya Rao', sent_payload['system_instruction']['parts'][0]['text'])

    def test_interview_24h_reminders(self):
        self._login('ananya.rao@example.com')
        # Seeded interviews are +2 days and +5 days away -> not due yet
        empty_res = self.client.get('/api/interviews/reminders/')
        self.assertEqual(empty_res.status_code, 200)
        self.assertTrue(empty_res.data['enabled'])
        self.assertEqual(len(empty_res.data['reminders']), 0)

        # Create one interview 12 hours from now (due!) and one cancelled 6 hours from now (ignored!)
        due_start = timezone.now() + timedelta(hours=12)
        self.client.post('/api/interviews/', {
            'title': 'System Design Round',
            'company_name': 'Kaveri Systems',
            'starts_at': due_start.isoformat(),
            'ends_at': (due_start + timedelta(hours=1)).isoformat(),
            'mode': 'video',
            'location': 'https://meet.example.com/design',
        }, format='json')
        cancelled_start = timezone.now() + timedelta(hours=6)
        self.client.post('/api/interviews/', {
            'title': 'Cancelled Screening',
            'company_name': 'Old Co',
            'starts_at': cancelled_start.isoformat(),
            'ends_at': (cancelled_start + timedelta(minutes=30)).isoformat(),
            'mode': 'phone',
            'status': 'cancelled',
        }, format='json')

        res1 = self.client.get('/api/interviews/reminders/')
        self.assertEqual(res1.status_code, 200)
        self.assertEqual(len(res1.data['reminders']), 1)
        reminder = res1.data['reminders'][0]
        self.assertEqual(reminder['title'], 'System Design Round')
        self.assertIn('Ananya', reminder['spoken_message'])
        self.assertIn('Kaveri Systems', reminder['spoken_message'])

        # Calling again must not duplicate the 24h notification
        self.client.get('/api/interviews/reminders/')
        notifs = self.client.get('/api/notifications/')
        dup_count = sum(1 for n in notifs.data if n['title'] == '24h reminder: System Design Round')
        self.assertEqual(dup_count, 1)

        # Turning off interview_reminders in settings silences reminders
        self.client.patch('/api/settings/', {'interview_reminders': False}, format='json')
        off_res = self.client.get('/api/interviews/reminders/')
        self.assertFalse(off_res.data['enabled'])
        self.assertEqual(off_res.data['reminders'], [])

    # ------------------------------------------------------------------
    # Recruiter AI Agent, Advanced Filtering & Voice Assistant Tests
    # ------------------------------------------------------------------

    def test_employer_jobs_and_applications_advanced_filters(self):
        self._login('hr@kaveritech.example')

        # Active vacancies only
        active = self.client.get('/api/employer/jobs/?is_active=true')
        self.assertEqual(active.status_code, 200)
        self.assertTrue(all(j['is_active'] for j in active.data))
        self.assertGreaterEqual(len(active.data), 3)

        # Closed vacancies only
        closed = self.client.get('/api/employer/jobs/?is_active=false')
        self.assertEqual(closed.status_code, 200)
        self.assertGreaterEqual(len(closed.data), 1)
        self.assertTrue(all(not j['is_active'] for j in closed.data))

        # Location + keyword
        hyb = self.client.get('/api/employer/jobs/?location=Hyderabad&search=Data')
        self.assertEqual(hyb.status_code, 200)
        self.assertEqual(len(hyb.data), 1)
        self.assertEqual(hyb.data[0]['title'], 'Data Analyst')

        # Applicants enriched with skills & AI match score
        apps = self.client.get('/api/employer/applications/?ordering=-match_score')
        self.assertEqual(apps.status_code, 200)
        self.assertGreaterEqual(len(apps.data), 2)
        for app in apps.data:
            self.assertIn('match', app)
            self.assertIn('score', app['match'])
            self.assertIn('skills', app['candidate'])
            self.assertIn('years_experience', app['candidate'])

        # Filter applicants by skill
        react_apps = self.client.get('/api/employer/applications/?skills=React')
        self.assertEqual(react_apps.status_code, 200)
        self.assertGreaterEqual(len(react_apps.data), 1)
        self.assertTrue(all('React' in a['candidate']['skills'] for a in react_apps.data))

    def test_recruiter_agent_permissions_and_company_isolation(self):
        # Job seeker cannot access recruiter AI endpoints
        self._login('ananya.rao@example.com')
        for path in ('/api/employer/ai-agent/status/', '/api/employer/ai-agent/insights/'):
            self.assertEqual(self.client.get(path).status_code, 403)
        self.assertEqual(self.client.post('/api/employer/ai-agent/chat/', {'message': 'hi'}, format='json').status_code, 403)

        # Employer A (Kaveri) cannot see or mutate Employer B (Velan) application
        from api.models import Application
        velan_app = Application.objects.filter(job__company__name='Velan Cloud Labs').first()
        self.assertIsNotNone(velan_app)

        self._login('hr@kaveritech.example')
        screen_other = self.client.post(f'/api/employer/ai-agent/screen/{velan_app.id}/', {}, format='json')
        self.assertEqual(screen_other.status_code, 404)

        action_other = self.client.post('/api/employer/ai-agent/action/', {
            'type': 'update_application_status',
            'application_ids': [velan_app.id],
            'new_status': 'rejected',
        }, format='json')
        self.assertEqual(action_other.status_code, 404)

    @override_settings(GEMINI_API_KEY='')
    def test_recruiter_agent_local_fallback_english_and_tanglish(self):
        self._login('hr@kaveritech.example')

        status_res = self.client.get('/api/employer/ai-agent/status/')
        self.assertEqual(status_res.status_code, 200)
        self.assertFalse(status_res.data['configured'])
        self.assertIn('insights', status_res.data)

        # Tanglish vacancy query
        res1 = self.client.post('/api/employer/ai-agent/chat/', {
            'message': 'active Hyderabad vacancies kaattu',
        }, format='json')
        self.assertEqual(res1.status_code, 200)
        self.assertFalse(res1.data['ai_powered'])
        self.assertEqual(res1.data['language'], 'tanglish')
        self.assertEqual(res1.data['active_filters']['target'], 'jobs')
        self.assertEqual(len(res1.data['vacancies']), 1)

        # Applicants ranking query
        res2 = self.client.post('/api/employer/ai-agent/chat/', {
            'message': 'Show React applicants ranked by match score',
        }, format='json')
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res2.data['active_filters']['target'], 'applications')
        self.assertGreaterEqual(len(res2.data['applicants']), 1)

    @override_settings(GEMINI_API_KEY='test-key', GEMINI_MODEL='gemini-3.5-flash-lite')
    def test_recruiter_agent_gemini_tool_calling_and_safe_action(self):
        self._login('hr@kaveritech.example')

        # Step 1: Gemini requests filter_vacancies tool call (with thoughtSignature)
        step1_body = json.dumps({
            'candidates': [{
                'content': {
                    'role': 'model',
                    'parts': [{
                        'functionCall': {
                            'name': 'filter_vacancies',
                            'args': {'is_active': True, 'location': 'Bengaluru'},
                        },
                        'thoughtSignature': 'sig-abc-123',
                    }],
                }
            }]
        }).encode('utf-8')
        # Step 2: Gemini produces final spoken-friendly response
        step2_body = json.dumps({
            'candidates': [{
                'content': {
                    'role': 'model',
                    'parts': [{'text': 'Bengaluru la 2 active vacancies iruku: Frontend Engineer and Backend Engineer.'}],
                }
            }]
        }).encode('utf-8')

        mock_r1, mock_r2 = MagicMock(), MagicMock()
        mock_r1.read.return_value = step1_body
        mock_r1.__enter__.return_value = mock_r1
        mock_r2.read.return_value = step2_body
        mock_r2.__enter__.return_value = mock_r2

        with patch('api.gemini.urllib.request.urlopen', side_effect=[mock_r1, mock_r2]) as mock_open:
            res = self.client.post('/api/employer/ai-agent/chat/', {
                'message': 'Bengaluru la irukura active vacancies kaattu',
            }, format='json')

        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['ai_powered'])
        self.assertEqual(res.data['tool_trace'][0]['tool'], 'filter_vacancies')
        self.assertEqual(res.data['active_filters']['target'], 'jobs')
        self.assertGreaterEqual(len(res.data['vacancies']), 2)

        # Ensure thoughtSignature was preserved in second turn sent back to Gemini
        second_payload = json.loads(mock_open.call_args_list[1][0][0].data.decode('utf-8'))
        self.assertEqual(second_payload['contents'][1]['parts'][0]['thoughtSignature'], 'sig-abc-123')
        self.assertEqual(second_payload['contents'][2]['parts'][0]['functionResponse']['name'], 'filter_vacancies')

        # Test confirmed safe action execution
        from api.models import Application
        target_app = Application.objects.filter(job__company__name='Kaveri Systems', status='applied').first()
        self.assertIsNotNone(target_app)
        act_res = self.client.post('/api/employer/ai-agent/action/', {
            'type': 'update_application_status',
            'application_ids': [target_app.id],
            'new_status': 'shortlisted',
            'note': 'Confirmed via Recruiter AI test',
        }, format='json')
        self.assertEqual(act_res.status_code, 200, act_res.data)
        self.assertTrue(act_res.data['ok'])
        target_app.refresh_from_db()
        self.assertEqual(target_app.status, 'shortlisted')

    @override_settings(GEMINI_API_KEY='test-key', GEMINI_MODEL='gemini-3.5-flash-lite')
    def test_recruiter_agent_ai_screening_brief(self):
        self._login('hr@kaveritech.example')
        from api.models import Application
        target_app = Application.objects.filter(job__company__name='Kaveri Systems').first()
        mock_response = MagicMock()
        mock_response.read.return_value = json.dumps({
            'candidates': [{
                'content': {
                    'parts': [{
                        'text': json.dumps({
                            'fit_score': 88,
                            'verdict': 'Strong Match',
                            'executive_summary': 'Strong alignment across core stack and experience.',
                            'strengths': ['Deep React experience', 'Clean API background'],
                            'gaps_and_risks': ['Verify system design depth'],
                            'interview_questions': ['Describe your biggest React performance optimization.'],
                            'recommended_action': 'shortlisted',
                            'recommended_reason': 'High skill overlap and relevant experience.',
                            'spoken_brief': 'Candidate scored 88 percent fit. Recommended to shortlist.',
                        })
                    }]
                }
            }]
        }).encode('utf-8')
        mock_response.__enter__.return_value = mock_response

        with patch('api.gemini.urllib.request.urlopen', return_value=mock_response):
            res = self.client.post(f'/api/employer/ai-agent/screen/{target_app.id}/', {}, format='json')

        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['brief']['ai_powered'])
        self.assertEqual(res.data['brief']['fit_score'], 88)
        self.assertEqual(res.data['brief']['recommended_action'], 'shortlisted')
