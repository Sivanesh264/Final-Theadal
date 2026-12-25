from datetime import date, timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from api.models import (
    Application,
    ApplicationHistory,
    CandidateProfile,
    CareerRoadmap,
    Company,
    EducationEntry,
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


def _upsert_user(email, password, first_name, last_name, account_type, is_staff=False, is_superuser=False):
    user, created = User.objects.get_or_create(
        email=email,
        defaults={
            'first_name': first_name,
            'last_name': last_name,
            'account_type': account_type,
            'is_email_verified': True,
            'is_staff': is_staff,
            'is_superuser': is_superuser,
        },
    )
    if created:
        user.set_password(password)
        user.save(update_fields=['password'])
    else:
        changed = False
        if not user.is_email_verified:
            user.is_email_verified = True
            changed = True
        if changed:
            user.save(update_fields=['is_email_verified'])
    UserSettings.objects.get_or_create(user=user)
    return user


class Command(BaseCommand):
    help = 'Seed the Theadal database with realistic demo accounts, companies, jobs, roadmaps, applications, and interviews.'

    @transaction.atomic
    def handle(self, *args, **options):
        now = timezone.now()
        today = now.date()

        # ------------------------------------------------------------------
        # 1. Users
        # ------------------------------------------------------------------
        _upsert_user(
            'admin@theadal.example', 'Admin@2026',
            'Theadal', 'Admin', User.ACCOUNT_JOB_SEEKER,
            is_staff=True, is_superuser=True,
        )
        ananya = _upsert_user(
            'ananya.rao@example.com', 'Theadal@2026',
            'Ananya', 'Rao', User.ACCOUNT_JOB_SEEKER,
        )
        karthik = _upsert_user(
            'karthik.menon@example.com', 'Theadal@2026',
            'Karthik', 'Menon', User.ACCOUNT_JOB_SEEKER,
        )
        recruiter_kaveri = _upsert_user(
            'hr@kaveritech.example', 'Theadal@2026',
            'Meera', 'Krishnan', User.ACCOUNT_EMPLOYER,
        )
        recruiter_velan = _upsert_user(
            'talent@velancloud.example', 'Theadal@2026',
            'Arjun', 'Subramanian', User.ACCOUNT_EMPLOYER,
        )

        # ------------------------------------------------------------------
        # 2. Candidate Profiles & Resumes
        # ------------------------------------------------------------------
        ananya_profile, _ = CandidateProfile.objects.update_or_create(
            user=ananya,
            defaults={
                'first_name': 'Ananya',
                'last_name': 'Rao',
                'phone': '+91 98450 11223',
                'city': 'Bengaluru',
                'country': 'India',
                'headline': 'Full Stack Developer · React, TypeScript & Django',
                'summary': (
                    'Product-focused software engineer with 3 years of experience building accessible web '
                    'applications, REST APIs, and responsive user interfaces for high-growth teams.'
                ),
                'years_experience': 3,
                'education_level': 'Bachelor’s degree',
                'linkedin_url': 'https://linkedin.com/in/ananya-rao-example',
                'portfolio_url': 'https://ananyarao.example',
            },
        )
        ananya_profile.skills.set(Skill.sync_list([
            'React', 'TypeScript', 'JavaScript', 'Python', 'Django',
            'SQL', 'HTML', 'CSS', 'Git', 'Figma',
        ]))
        if not ananya_profile.education.exists():
            EducationEntry.objects.create(
                profile=ananya_profile,
                institution='Anna University',
                qualification='Bachelor’s degree',
                field_of_study='Computer Science',
                start_year=2019,
                end_year=2023,
                description='Graduated with First Class Distinction. Led the campus web accessibility club.',
            )
        if not ananya_profile.experience.exists():
            ExperienceEntry.objects.create(
                profile=ananya_profile,
                company='Kaveri Digital Studio',
                title='Software Engineer',
                location='Bengaluru, India',
                start_date=date(2023, 7, 1),
                is_current=True,
                description='Built React + TypeScript dashboards and Django REST APIs serving 120K monthly users.',
            )
            ExperienceEntry.objects.create(
                profile=ananya_profile,
                company='Marina Labs',
                title='Frontend Engineering Intern',
                location='Chennai, India',
                start_date=date(2022, 6, 1),
                end_date=date(2023, 4, 30),
                is_current=False,
                description='Implemented reusable design system components and improved Lighthouse performance scores by 24 points.',
            )

        ananya_resume, _ = Resume.objects.get_or_create(
            user=ananya,
            title='Ananya Rao — Full Stack Developer',
            defaults={
                'template': Resume.TEMPLATE_MODERN,
                'content': {
                    'name': 'Ananya Rao',
                    'headline': 'Full Stack Developer · React & Django',
                    'email': 'ananya.rao@example.com',
                    'phone': '+91 98450 11223',
                    'location': 'Bengaluru, India',
                    'modern_color': 'blue',
                    'summary': (
                        'Full stack developer with 3 years of experience crafting fast, accessible React '
                        'interfaces and reliable Django REST backends.'
                    ),
                    'education': 'B.E. Computer Science, Anna University (2019–2023) · First Class Distinction',
                    'experience': (
                        'Software Engineer · Kaveri Digital Studio (2023–Present)\n'
                        '• Shipped role-based analytics workflows in React, TypeScript, and Django.\n'
                        '• Cut API p95 latency by 38% via query optimization and pagination.\n\n'
                        'Frontend Intern · Marina Labs (2022–2023)\n'
                        '• Built accessible UI kit components used across four client portals.'
                    ),
                    'skills': 'React\nTypeScript\nJavaScript\nPython\nDjango\nSQL\nHTML & CSS\nGit\nFigma',
                    'projects': 'Theadal UI Prototype — Responsive job search workspace built with React and Vite.',
                    'certifications': 'AWS Certified Cloud Practitioner · 2024',
                },
            },
        )

        karthik_profile, _ = CandidateProfile.objects.update_or_create(
            user=karthik,
            defaults={
                'first_name': 'Karthik',
                'last_name': 'Menon',
                'phone': '+91 98840 77889',
                'city': 'Chennai',
                'country': 'India',
                'headline': 'Data Analyst · SQL, Python & Business Intelligence',
                'summary': (
                    'Detail-oriented analyst turning product and operations datasets into clear forecasts, '
                    'executive dashboards, and measurable process improvements.'
                ),
                'years_experience': 2.5,
                'education_level': 'Bachelor’s degree',
                'linkedin_url': 'https://linkedin.com/in/karthik-menon-example',
            },
        )
        karthik_profile.skills.set(Skill.sync_list([
            'SQL', 'Python', 'Data analysis', 'Excel', 'Communication', 'Tableau',
        ]))
        if not karthik_profile.education.exists():
            EducationEntry.objects.create(
                profile=karthik_profile,
                institution='University of Madras',
                qualification='Bachelor’s degree',
                field_of_study='Data Science',
                start_year=2020,
                end_year=2023,
                description='Specialized in applied statistics and database systems.',
            )
        if not karthik_profile.experience.exists():
            ExperienceEntry.objects.create(
                profile=karthik_profile,
                company='Bayview Logistics',
                title='Junior Data Analyst',
                location='Chennai, India',
                start_date=date(2023, 8, 1),
                is_current=True,
                description='Automated weekly KPI reports using SQL and Python, saving 10 hours per week.',
            )

        karthik_resume, _ = Resume.objects.get_or_create(
            user=karthik,
            title='Karthik Menon — Data Analyst',
            defaults={
                'template': Resume.TEMPLATE_CLASSIC,
                'content': {
                    'name': 'Karthik Menon',
                    'headline': 'Data Analyst · SQL, Python & BI',
                    'email': 'karthik.menon@example.com',
                    'phone': '+91 98840 77889',
                    'location': 'Chennai, India',
                    'summary': 'Analytical problem-solver with 2.5 years of experience in SQL reporting, Python automation, and stakeholder storytelling.',
                    'education': 'B.Sc. Data Science, University of Madras (2020–2023)',
                    'experience': 'Junior Data Analyst · Bayview Logistics (2023–Present)\n• Built automated SQL + Python dashboards covering 18 regional hubs.',
                    'skills': 'SQL\nPython\nData analysis\nExcel\nTableau\nCommunication',
                    'projects': 'Supply Chain Delay Tracker — Reduced stockout alerts by 17%.',
                    'certifications': 'Google Data Analytics Professional Certificate · 2024',
                },
            },
        )

        # ------------------------------------------------------------------
        # 3. Companies
        # ------------------------------------------------------------------
        kaveri, _ = Company.objects.update_or_create(
            owner=recruiter_kaveri,
            defaults={
                'name': 'Kaveri Systems',
                'website': 'https://kaverisystems.example',
                'industry': 'Technology',
                'description': (
                    'Kaveri Systems builds workflow software and developer platforms for mid-market teams '
                    'across India and Southeast Asia. We prioritize thoughtful engineering, clear writing, and flexible hybrid work.'
                ),
                'contact_phone': '+91 80 4123 5600',
                'city': 'Bengaluru',
                'country': 'India',
            },
        )
        velan, _ = Company.objects.update_or_create(
            owner=recruiter_velan,
            defaults={
                'name': 'Velan Cloud Labs',
                'website': 'https://velancloud.example',
                'industry': 'Technology',
                'description': (
                    'Velan Cloud Labs helps enterprises modernize data pipelines and customer-facing web apps '
                    'with teams in Chennai, Remote India, and Dubai.'
                ),
                'contact_phone': '+91 44 2815 9900',
                'city': 'Chennai',
                'country': 'India',
            },
        )

        extra_companies = {}
        for spec in [
            ('Madurai Digital Craft', 'https://maduraidigital.example', 'Design & Technology', 'Bengaluru', 'India', 'Independent product design and front-end engineering studio.'),
            ('Deccan FinTech', 'https://deccanfintech.example', 'Finance', 'Mumbai', 'India', 'Digital lending and treasury analytics platform for Indian SMEs.'),
            ('Sahyadri Commerce', 'https://sahyadricommerce.example', 'Retail', 'Pune', 'India', 'Omnichannel commerce tools connecting neighborhood retailers nationwide.'),
            ('Coromandel Retail', 'https://coromandelretail.example', 'Consulting', 'Delhi', 'India', 'Operations advisory and analytics group serving consumer brands.'),
            ('Nordic Mobility GmbH', 'https://nordicmobility.example', 'Technology', 'Berlin', 'Germany', 'Electric fleet routing and commuter mobility platform operating across the EU.'),
            ('Rhine AI Systems', 'https://rhineai.example', 'Technology', 'Munich', 'Germany', 'Applied machine learning software for industrial energy efficiency.'),
            ('Meridian Health SG', 'https://meridianhealth.example', 'Healthcare', 'Singapore', 'Singapore', 'Connected clinical scheduling and patient record software across APAC.'),
            ('Maple Leaf Analytics', 'https://mapleleafanalytics.example', 'Data & AI', 'Toronto', 'Canada', 'Geospatial forecasting and climate risk analytics for municipalities.'),
            ('Thames Civic Digital', 'https://thamescivic.example', 'Government', 'London', 'United Kingdom', 'Service design consultancy modernizing digital public services.'),
            ('Harbour Works Pty', 'https://harbourworks.example', 'Technology', 'Sydney', 'Australia', 'Field operations apps for renewable energy and maritime teams.'),
            ('Staff Selection Commission (SSC)', 'https://ssc.gov.in', 'Government', 'New Delhi', 'India', 'National recruitment commission for Group B and Group C posts across Government of India ministries.'),
            ('IBPS', 'https://ibps.in', 'Government', 'Mumbai', 'India', 'Institute of Banking Personnel Selection conducting recruitment for public sector banks.'),
            ('Railway Recruitment Board (RRB)', 'https://indianrailways.gov.in', 'Government', 'Chennai', 'India', 'Official recruitment board for Non-Technical Popular Categories across Indian Railways.'),
            ('UPSC', 'https://upsc.gov.in', 'Government', 'New Delhi', 'India', 'Union Public Service Commission recruiting Group A and Group B civil and administrative officers.'),
            ('TNPSC', 'https://tnpsc.gov.in', 'Government', 'Chennai', 'India', 'Tamil Nadu Public Service Commission overseeing state engineering and administrative appointments.'),
            ('ISRO', 'https://isro.gov.in', 'Government', 'Bengaluru', 'India', 'Indian Space Research Organisation advancing satellite, launch vehicle, and Earth observation missions.'),
            ('DRDO', 'https://drdo.gov.in', 'Government', 'Hyderabad', 'India', 'Defence Research & Development Organisation conducting applied science and systems engineering.'),
        ]:
            comp, _ = Company.objects.get_or_create(
                name=spec[0],
                defaults={
                    'website': spec[1],
                    'industry': spec[2],
                    'city': spec[3],
                    'country': spec[4],
                    'description': spec[5],
                },
            )
            extra_companies[spec[0]] = comp

        # ------------------------------------------------------------------
        # 4. Jobs (10 private, 7 foreign, 7 government = 24 jobs)
        # ------------------------------------------------------------------
        job_specs = [
            # --- PRIVATE (employer listings + curated) ---
            {
                'title': 'Frontend Engineer (React)',
                'company': kaveri,
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Bengaluru',
                'country': 'India',
                'salary_min': 1200000,
                'salary_max': 1800000,
                'salary_currency': 'INR',
                'description': (
                    'Join our core web platform team to build responsive React + TypeScript experiences used daily '
                    'by operations teams. You will collaborate closely with product designers, shape component APIs, '
                    'and champion accessibility and web performance.'
                ),
                'qualifications': 'Bachelor’s degree or equivalent experience; 2+ years with modern React, TypeScript, and CSS.',
                'application_questions': [
                    'Share a React feature or component you are most proud of building.',
                    'What is your earliest available joining date?',
                ],
                'skills': ['React', 'TypeScript', 'JavaScript', 'CSS', 'Git', 'Figma'],
                'application_deadline': today + timedelta(days=25),
                'application_url': '',
                'source_name': Job.EMPLOYER_SOURCE_NAME,
                'is_active': True,
                'age_days': 1,
            },
            {
                'title': 'Backend Engineer (Python/Django)',
                'company': kaveri,
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Bengaluru',
                'country': 'India',
                'salary_min': 1400000,
                'salary_max': 2200000,
                'salary_currency': 'INR',
                'description': (
                    'Design, build, and maintain reliable REST APIs using Django REST Framework and PostgreSQL. '
                    'Own background task reliability, query optimization, and security reviews across core billing and workflow services.'
                ),
                'qualifications': '2–5 years building Python/Django APIs with strong relational database design skills.',
                'application_questions': [
                    'Describe a slow SQL query or API bottleneck you diagnosed and fixed.',
                ],
                'skills': ['Python', 'Django', 'SQL', 'AWS', 'Git'],
                'application_deadline': today + timedelta(days=30),
                'application_url': '',
                'source_name': Job.EMPLOYER_SOURCE_NAME,
                'is_active': True,
                'age_days': 2,
            },
            {
                'title': 'Data Analyst',
                'company': kaveri,
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_ENTRY,
                'industry': 'Technology',
                'city': 'Hyderabad',
                'country': 'India',
                'salary_min': 700000,
                'salary_max': 1100000,
                'salary_currency': 'INR',
                'description': (
                    'Partner with product and growth teams to define metrics, uncover funnel drop-offs, and build '
                    'clear weekly dashboards using SQL, Python, and spreadsheet models.'
                ),
                'qualifications': 'Strong SQL fundamentals, comfort with Python or Excel modeling, and clear written communication.',
                'application_questions': [
                    'Tell us about an insight from data that changed a team decision.',
                ],
                'skills': ['SQL', 'Python', 'Data analysis', 'Excel', 'Communication'],
                'application_deadline': today + timedelta(days=20),
                'application_url': '',
                'source_name': Job.EMPLOYER_SOURCE_NAME,
                'is_active': True,
                'age_days': 3,
            },
            {
                'title': 'QA Automation Lead',
                'company': kaveri,
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_SENIOR,
                'industry': 'Technology',
                'city': 'Bengaluru',
                'country': 'India',
                'salary_min': 1800000,
                'salary_max': 2500000,
                'salary_currency': 'INR',
                'description': 'Lead end-to-end automated testing across web and API suites. (Archived role from last quarter.)',
                'qualifications': '5+ years in QA automation with CI pipelines.',
                'application_questions': [],
                'skills': ['Python', 'JavaScript', 'Git'],
                'application_deadline': today - timedelta(days=10),
                'application_url': '',
                'source_name': Job.EMPLOYER_SOURCE_NAME,
                'is_active': False,
                'age_days': 45,
            },
            {
                'title': 'Full Stack Developer',
                'company': velan,
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Chennai',
                'country': 'India',
                'salary_min': 1100000,
                'salary_max': 1700000,
                'salary_currency': 'INR',
                'description': (
                    'Build customer-facing cloud portals end-to-end using React, TypeScript, Python/Django, and SQL. '
                    'Ideal for engineers who enjoy owning features from UX sketch through deployment.'
                ),
                'qualifications': '2+ years shipping full-stack web applications with React and Python or Node.js.',
                'application_questions': [
                    'Which side of the stack do you enjoy most, and why?',
                    'Are you comfortable working hybrid from Chennai twice a week?',
                ],
                'skills': ['React', 'TypeScript', 'Python', 'Django', 'SQL', 'Git'],
                'application_deadline': today + timedelta(days=28),
                'application_url': '',
                'source_name': Job.EMPLOYER_SOURCE_NAME,
                'is_active': True,
                'age_days': 2,
            },
            {
                'title': 'Analytics Engineer',
                'company': velan,
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Remote',
                'country': 'India',
                'salary_min': 1300000,
                'salary_max': 1900000,
                'salary_currency': 'INR',
                'description': (
                    'Transform raw event streams into clean, well-tested analytics models powering executive dashboards '
                    'and self-serve customer reporting. Fully remote within India.'
                ),
                'qualifications': 'Experience with SQL modeling, Python ETL scripts, and stakeholder collaboration.',
                'application_questions': [
                    'Describe how you validate data quality before shipping a dashboard.',
                ],
                'skills': ['SQL', 'Python', 'Data analysis', 'AWS', 'Communication'],
                'application_deadline': today + timedelta(days=35),
                'application_url': '',
                'source_name': Job.EMPLOYER_SOURCE_NAME,
                'is_active': True,
                'age_days': 4,
            },
            {
                'title': 'Product Designer',
                'company': extra_companies['Madurai Digital Craft'],
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Bengaluru',
                'country': 'India',
                'salary_min': 1000000,
                'salary_max': 1600000,
                'salary_currency': 'INR',
                'description': (
                    'Craft calm, usable interfaces across mobile and web products. Run lightweight user interviews, '
                    'maintain Figma design systems, and pair closely with frontend engineers during implementation.'
                ),
                'qualifications': 'Portfolio showing end-to-end UX research, interaction design, and visual polish.',
                'application_questions': [],
                'skills': ['Figma', 'User research', 'HTML', 'CSS', 'Communication'],
                'application_deadline': today + timedelta(days=22),
                'application_url': 'https://maduraidigital.example/careers/product-designer',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 3,
            },
            {
                'title': 'Senior Data Analyst',
                'company': extra_companies['Deccan FinTech'],
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_SENIOR,
                'industry': 'Finance',
                'city': 'Mumbai',
                'country': 'India',
                'salary_min': 1500000,
                'salary_max': 2400000,
                'salary_currency': 'INR',
                'description': (
                    'Own risk cohorts, repayment analytics, and portfolio stress testing for our SME lending business. '
                    'Work directly with leadership to evaluate pricing and underwriting experiments.'
                ),
                'qualifications': '4+ years in fintech or banking analytics with deep SQL and Python expertise.',
                'application_questions': [],
                'skills': ['SQL', 'Python', 'Data analysis', 'Excel', 'Tableau'],
                'application_deadline': today + timedelta(days=27),
                'application_url': 'https://deccanfintech.example/careers/senior-data-analyst',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 5,
            },
            {
                'title': 'Product Manager',
                'company': extra_companies['Sahyadri Commerce'],
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Retail',
                'city': 'Pune',
                'country': 'India',
                'salary_min': 1600000,
                'salary_max': 2500000,
                'salary_currency': 'INR',
                'description': (
                    'Guide our merchant onboarding and inventory planning roadmap. Translate field research into '
                    'focused quarterly milestones alongside engineering and design leads.'
                ),
                'qualifications': '3+ years in product management, business analysis, or customer-facing SaaS roles.',
                'application_questions': [],
                'skills': ['Project management', 'Data analysis', 'Communication', 'User research'],
                'application_deadline': today + timedelta(days=19),
                'application_url': 'https://sahyadricommerce.example/careers/pm',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 6,
            },
            {
                'title': 'Business Analyst Intern',
                'company': extra_companies['Coromandel Retail'],
                'category': Job.CATEGORY_PRIVATE,
                'job_type': Job.TYPE_INTERNSHIP,
                'experience_level': Job.EXP_ENTRY,
                'industry': 'Consulting',
                'city': 'Delhi',
                'country': 'India',
                'salary_min': 300000,
                'salary_max': 420000,
                'salary_currency': 'INR',
                'description': (
                    'Six-month paid internship supporting store-network diagnostics, market sizing research, '
                    'and client slide decks with mentorship from senior consultants.'
                ),
                'qualifications': 'Final-year undergraduate or recent graduate with strong Excel and communication skills.',
                'application_questions': [],
                'skills': ['Excel', 'Data analysis', 'Communication', 'SQL'],
                'application_deadline': today + timedelta(days=18),
                'application_url': 'https://coromandelretail.example/careers/ba-intern',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 7,
            },

            # --- FOREIGN (global roles including Germany!) ---
            {
                'title': 'Frontend Platform Engineer',
                'company': extra_companies['Nordic Mobility GmbH'],
                'category': Job.CATEGORY_FOREIGN,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Berlin',
                'country': 'Germany',
                'salary_min': 65000,
                'salary_max': 85000,
                'salary_currency': 'EUR',
                'description': (
                    'Help cities across Europe electrify transit fleets. You will build real-time dispatch dashboards '
                    'in React and TypeScript. EU Blue Card visa sponsorship and relocation package provided.'
                ),
                'qualifications': '3+ years with React/TypeScript, testing practices, and fluent English (German is a bonus). Visa sponsorship available.',
                'application_questions': [],
                'skills': ['React', 'TypeScript', 'JavaScript', 'CSS', 'Git'],
                'application_deadline': today + timedelta(days=40),
                'application_url': 'https://nordicmobility.example/jobs/frontend-berlin',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 1,
            },
            {
                'title': 'Senior Software Engineer (Python)',
                'company': extra_companies['Rhine AI Systems'],
                'category': Job.CATEGORY_FOREIGN,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_SENIOR,
                'industry': 'Technology',
                'city': 'Munich',
                'country': 'Germany',
                'salary_min': 75000,
                'salary_max': 98000,
                'salary_currency': 'EUR',
                'description': (
                    'Build scalable telemetry ingestion services and Django/FastAPI platforms optimizing energy usage '
                    'for manufacturing plants across Germany. Full relocation and Blue Card support.'
                ),
                'qualifications': '4+ years with Python, SQL, cloud deployment, and distributed backend systems.',
                'application_questions': [],
                'skills': ['Python', 'Django', 'SQL', 'AWS', 'Git'],
                'application_deadline': today + timedelta(days=42),
                'application_url': 'https://rhineai.example/jobs/senior-python-munich',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 4,
            },
            {
                'title': 'Cloud Full Stack Engineer',
                'company': extra_companies['Meridian Health SG'],
                'category': Job.CATEGORY_FOREIGN,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Healthcare',
                'city': 'Singapore',
                'country': 'Singapore',
                'salary_min': 78000,
                'salary_max': 108000,
                'salary_currency': 'SGD',
                'description': (
                    'Deliver secure clinical scheduling portals for partner hospitals in Singapore. '
                    'Employment Pass sponsorship and flexible hybrid schedule included.'
                ),
                'qualifications': '3+ years with React, Python or Node.js, relational databases, and secure API design.',
                'application_questions': [],
                'skills': ['React', 'Python', 'SQL', 'AWS', 'TypeScript'],
                'application_deadline': today + timedelta(days=34),
                'application_url': 'https://meridianhealth.example/careers/cloud-fullstack',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 2,
            },
            {
                'title': 'Data Scientist',
                'company': extra_companies['Maple Leaf Analytics'],
                'category': Job.CATEGORY_FOREIGN,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Toronto',
                'country': 'Canada',
                'salary_min': 92000,
                'salary_max': 125000,
                'salary_currency': 'CAD',
                'description': (
                    'Develop weather and infrastructure resilience models serving North American municipalities. '
                    'Hybrid office in downtown Toronto; work-permit support for qualified international candidates.'
                ),
                'qualifications': 'Degree in CS, Statistics, or related field; strong Python, SQL, and applied ML fundamentals.',
                'application_questions': [],
                'skills': ['Python', 'SQL', 'Data analysis', 'Communication'],
                'application_deadline': today + timedelta(days=38),
                'application_url': 'https://mapleleafanalytics.example/careers/data-scientist',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 6,
            },
            {
                'title': 'UX Designer (Public Services)',
                'company': extra_companies['Thames Civic Digital'],
                'category': Job.CATEGORY_FOREIGN,
                'job_type': Job.TYPE_CONTRACT,
                'experience_level': Job.EXP_SENIOR,
                'industry': 'Consulting',
                'city': 'London',
                'country': 'United Kingdom',
                'salary_min': 56000,
                'salary_max': 74000,
                'salary_currency': 'GBP',
                'description': (
                    'Lead accessible service design sprints helping citizens apply for housing and education programs. '
                    '12-month contract with Skilled Worker visa pathway for eligible designers.'
                ),
                'qualifications': 'Strong portfolio in accessible web design, Figma, and qualitative user research.',
                'application_questions': [],
                'skills': ['Figma', 'User research', 'HTML', 'CSS', 'Communication'],
                'application_deadline': today + timedelta(days=29),
                'application_url': 'https://thamescivic.example/careers/ux-london',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 8,
            },
            {
                'title': 'Software Engineer (React & Node.js)',
                'company': extra_companies['Harbour Works Pty'],
                'category': Job.CATEGORY_FOREIGN,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Sydney',
                'country': 'Australia',
                'salary_min': 105000,
                'salary_max': 135000,
                'salary_currency': 'AUD',
                'description': (
                    'Build offline-capable inspection tools for solar and wind field engineers across Australia. '
                    'Generous annual learning stipend and relocation assistance.'
                ),
                'qualifications': '3+ years building web applications with React, TypeScript, and Node.js.',
                'application_questions': [],
                'skills': ['React', 'Node.js', 'TypeScript', 'JavaScript', 'Git'],
                'application_deadline': today + timedelta(days=45),
                'application_url': 'https://harbourworks.example/jobs/software-engineer-sydney',
                'source_name': 'Theadal curated',
                'is_active': True,
                'age_days': 9,
            },
            {
                'title': 'Product Operations Specialist',
                'company': velan,
                'category': Job.CATEGORY_FOREIGN,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Technology',
                'city': 'Dubai',
                'country': 'United Arab Emirates',
                'salary_min': 54000,
                'salary_max': 72000,
                'salary_currency': 'USD',
                'description': (
                    'Coordinate enterprise launches, customer feedback loops, and SLA tracking across our Middle East '
                    'cloud delivery hub in Dubai. Relocation support included.'
                ),
                'qualifications': '2+ years in SaaS operations, project coordination, or customer success with strong SQL/Excel fluency.',
                'application_questions': [
                    'Are you open to relocating to Dubai?',
                    'Share an example of a cross-team launch you coordinated.',
                ],
                'skills': ['Project management', 'Data analysis', 'Excel', 'Communication', 'SQL'],
                'application_deadline': today + timedelta(days=33),
                'application_url': '',
                'source_name': Job.EMPLOYER_SOURCE_NAME,
                'is_active': True,
                'age_days': 5,
            },

            # --- GOVERNMENT (Indian central & state exams) ---
            {
                'title': 'SSC CGL 2026 — Assistant Section Officer',
                'company': extra_companies['Staff Selection Commission (SSC)'],
                'category': Job.CATEGORY_GOVERNMENT,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_ENTRY,
                'industry': 'Government',
                'city': 'New Delhi',
                'country': 'India',
                'salary_min': 540000,
                'salary_max': 1708000,
                'salary_currency': 'INR',
                'description': (
                    'Combined Graduate Level (CGL) Examination recruitment for Group B Assistant Section Officer posts '
                    'in Central Secretariat Service, MEA, and Railway Board ministries. Selection via Tier-I and Tier-II computer-based exams.'
                ),
                'qualifications': 'Bachelor’s degree from a recognized university. Age limit: 20–30 years (relaxations per official notification).',
                'application_questions': [],
                'skills': ['Data analysis', 'Communication', 'Excel'],
                'application_deadline': today + timedelta(days=36),
                'application_url': 'https://ssc.gov.in',
                'source_name': 'Official notification',
                'is_active': True,
                'age_days': 1,
            },
            {
                'title': 'IBPS Bank PO 2026 — Probationary Officer',
                'company': extra_companies['IBPS'],
                'category': Job.CATEGORY_GOVERNMENT,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_ENTRY,
                'industry': 'Finance',
                'city': 'Mumbai',
                'country': 'India',
                'salary_min': 650000,
                'salary_max': 1150000,
                'salary_currency': 'INR',
                'description': (
                    'Common Recruitment Process for Probationary Officers / Management Trainees across 11 participating '
                    'public sector banks. Includes Prelims, Mains, and Interview stages.'
                ),
                'qualifications': 'Graduation in any discipline from a Government-recognized university. Age: 20–30 years.',
                'application_questions': [],
                'skills': ['Excel', 'Communication', 'Data analysis'],
                'application_deadline': today + timedelta(days=28),
                'application_url': 'https://ibps.in',
                'source_name': 'Official notification',
                'is_active': True,
                'age_days': 2,
            },
            {
                'title': 'RRB NTPC — Station Master & Senior Clerk',
                'company': extra_companies['Railway Recruitment Board (RRB)'],
                'category': Job.CATEGORY_GOVERNMENT,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_ENTRY,
                'industry': 'Government',
                'city': 'Chennai',
                'country': 'India',
                'salary_min': 420000,
                'salary_max': 1120000,
                'salary_currency': 'INR',
                'description': (
                    'Indian Railways graduate-level Non-Technical Popular Categories recruitment covering Station Master, '
                    'Senior Commercial cum Ticket Clerk, and Goods Train Manager vacancies.'
                ),
                'qualifications': 'Bachelor’s degree from a recognized university. CBT-1, CBT-2, and aptitude/typing test.',
                'application_questions': [],
                'skills': ['Communication', 'Project management'],
                'application_deadline': today + timedelta(days=44),
                'application_url': 'https://indianrailways.gov.in',
                'source_name': 'Official notification',
                'is_active': True,
                'age_days': 3,
            },
            {
                'title': 'UPSC — Administrative Officer (Grade I)',
                'company': extra_companies['UPSC'],
                'category': Job.CATEGORY_GOVERNMENT,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_MID,
                'industry': 'Government',
                'city': 'New Delhi',
                'country': 'India',
                'salary_min': 900000,
                'salary_max': 1850000,
                'salary_currency': 'INR',
                'description': (
                    'Direct recruitment to Group A Administrative Officer positions responsible for policy coordination, '
                    'public program monitoring, and statutory reporting across central departments.'
                ),
                'qualifications': 'Bachelor’s degree with at least 3 years of administrative or supervisory experience.',
                'application_questions': [],
                'skills': ['Project management', 'Communication', 'Excel'],
                'application_deadline': today + timedelta(days=48),
                'application_url': 'https://upsc.gov.in',
                'source_name': 'Official notification',
                'is_active': True,
                'age_days': 4,
            },
            {
                'title': 'Assistant Engineer (IT & Systems)',
                'company': extra_companies['TNPSC'],
                'category': Job.CATEGORY_GOVERNMENT,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_ENTRY,
                'industry': 'Government',
                'city': 'Chennai',
                'country': 'India',
                'salary_min': 560000,
                'salary_max': 1380000,
                'salary_currency': 'INR',
                'description': (
                    'State technical service appointment maintaining citizen portals, district network infrastructure, '
                    'and secure e-governance databases across Tamil Nadu.'
                ),
                'qualifications': 'B.E. / B.Tech in Computer Science or Information Technology.',
                'application_questions': [],
                'skills': ['Python', 'SQL', 'HTML', 'CSS', 'Git'],
                'application_deadline': today + timedelta(days=31),
                'application_url': 'https://tnpsc.gov.in',
                'source_name': 'Official notification',
                'is_active': True,
                'age_days': 5,
            },
            {
                'title': 'Scientist / Engineer SC (Computer Science)',
                'company': extra_companies['ISRO'],
                'category': Job.CATEGORY_GOVERNMENT,
                'job_type': Job.TYPE_FULL_TIME,
                'experience_level': Job.EXP_ENTRY,
                'industry': 'Research',
                'city': 'Bengaluru',
                'country': 'India',
                'salary_min': 950000,
                'salary_max': 1680000,
                'salary_currency': 'INR',
                'description': (
                    'Contribute to ground-station software, mission telemetry processing, and satellite imaging pipelines '
                    'at ISRO centres across Bengaluru, Thiruvananthapuram, and Sriharikota.'
                ),
                'qualifications': 'B.E. / B.Tech in Computer Science with minimum 65% aggregate (or CGPA 6.84/10).',
                'application_questions': [],
                'skills': ['Python', 'C++', 'SQL', 'Java', 'Git'],
                'application_deadline': today + timedelta(days=52),
                'application_url': 'https://isro.gov.in',
                'source_name': 'Official notification',
                'is_active': True,
                'age_days': 6,
            },
            {
                'title': 'Research Associate (Data & Systems)',
                'company': extra_companies['DRDO'],
                'category': Job.CATEGORY_GOVERNMENT,
                'job_type': Job.TYPE_CONTRACT,
                'experience_level': Job.EXP_MID,
                'industry': 'Research',
                'city': 'Hyderabad',
                'country': 'India',
                'salary_min': 800000,
                'salary_max': 1050000,
                'salary_currency': 'INR',
                'description': (
                    'Two-year research fellowship designing simulation tools and sensor-fusion analytics pipelines '
                    'in Hyderabad defence research laboratories.'
                ),
                'qualifications': 'Master’s degree in CS / Data Science or Doctorate in a relevant engineering discipline.',
                'application_questions': [],
                'skills': ['Python', 'C++', 'Data analysis', 'SQL'],
                'application_deadline': today + timedelta(days=26),
                'application_url': 'https://drdo.gov.in',
                'source_name': 'Official notification',
                'is_active': True,
                'age_days': 7,
            },
        ]

        created_jobs = {}
        for spec in job_specs:
            age_days = spec.pop('age_days')
            skill_names = spec.pop('skills')
            company = spec['company']
            job, created = Job.objects.get_or_create(
                title=spec['title'],
                company=company,
                defaults={
                    **spec,
                    'created_at': now - timedelta(days=age_days),
                },
            )
            if created:
                job.skills.set(Skill.sync_list(skill_names))
            created_jobs[spec['title']] = job

        # ------------------------------------------------------------------
        # 5. Saved Jobs, Applications, History, Interviews & Notifications
        # ------------------------------------------------------------------
        for title in ['Product Designer', 'Senior Data Analyst', 'Cloud Full Stack Engineer']:
            if title in created_jobs:
                SavedJob.objects.get_or_create(user=ananya, job=created_jobs[title])

        # Ananya's applications
        ananya_app_specs = [
            {
                'job': created_jobs['Frontend Engineer (React)'],
                'resume': ananya_resume,
                'applicant_name': 'Ananya Rao',
                'applicant_phone': '+91 98450 11223',
                'cover_letter': 'I would love to bring my React, TypeScript, and accessibility experience to Kaveri Systems.',
                'answers': [
                    {'question': 'Share a React feature or component you are most proud of building.', 'answer': 'Built a keyboard-accessible filter drawer and live dashboard grid reducing task time by 30%.'},
                    {'question': 'What is your earliest available joining date?', 'answer': '30 days notice period.'},
                ],
                'status': Application.STATUS_SHORTLISTED,
                'days_ago': 8,
                'history': [
                    (Application.STATUS_APPLIED, 'Application submitted', 8),
                    (Application.STATUS_UNDER_REVIEW, 'Recruiter reviewed resume', 5),
                    (Application.STATUS_SHORTLISTED, 'Shortlisted for technical discussion', 2),
                ],
            },
            {
                'job': created_jobs['Full Stack Developer'],
                'resume': ananya_resume,
                'applicant_name': 'Ananya Rao',
                'applicant_phone': '+91 98450 11223',
                'cover_letter': 'Excited to contribute across React and Django services at Velan Cloud Labs.',
                'answers': [
                    {'question': 'Which side of the stack do you enjoy most, and why?', 'answer': 'I enjoy bridging both—designing clean API contracts that make the UI effortless.'},
                    {'question': 'Are you comfortable working hybrid from Chennai twice a week?', 'answer': 'Yes, happy to relocate or commute hybrid.'},
                ],
                'status': Application.STATUS_INTERVIEW,
                'days_ago': 11,
                'history': [
                    (Application.STATUS_APPLIED, 'Application submitted', 11),
                    (Application.STATUS_UNDER_REVIEW, 'Profile matched React & Django stack', 8),
                    (Application.STATUS_SHORTLISTED, 'Moved to hiring panel', 6),
                    (Application.STATUS_INTERVIEW, 'Technical interview scheduled', 2),
                ],
            },
            {
                'job': created_jobs['Frontend Platform Engineer'],
                'resume': ananya_resume,
                'applicant_name': 'Ananya Rao',
                'applicant_phone': '+91 98450 11223',
                'cover_letter': 'Interested in building sustainable mobility interfaces in Berlin.',
                'answers': [],
                'status': Application.STATUS_UNDER_REVIEW,
                'days_ago': 4,
                'history': [
                    (Application.STATUS_APPLIED, 'Application submitted', 4),
                    (Application.STATUS_UNDER_REVIEW, 'Initial screening in progress', 2),
                ],
            },
            {
                'job': created_jobs['SSC CGL 2026 — Assistant Section Officer'],
                'resume': None,
                'applicant_name': 'Ananya Rao',
                'applicant_phone': '+91 98450 11223',
                'cover_letter': '',
                'answers': [],
                'status': Application.STATUS_APPLIED,
                'days_ago': 2,
                'history': [
                    (Application.STATUS_APPLIED, 'Tracked official SSC CGL exam application', 2),
                ],
            },
        ]

        ananya_apps = {}
        for spec in ananya_app_specs:
            app, created = Application.objects.get_or_create(
                user=ananya,
                job=spec['job'],
                defaults={
                    'resume': spec['resume'],
                    'applicant_name': spec['applicant_name'],
                    'applicant_phone': spec['applicant_phone'],
                    'cover_letter': spec['cover_letter'],
                    'answers': spec['answers'],
                    'status': spec['status'],
                    'applied_at': now - timedelta(days=spec['days_ago']),
                },
            )
            if created:
                for st, note, d in spec['history']:
                    ApplicationHistory.objects.create(
                        application=app,
                        status=st,
                        note=note,
                        created_at=now - timedelta(days=d),
                    )
            ananya_apps[spec['job'].title] = app

        # Karthik's applications (populate employer pipelines)
        for job_title, status_val, answers, cover in [
            (
                'Data Analyst',
                Application.STATUS_APPLIED,
                [{'question': 'Tell us about an insight from data that changed a team decision.', 'answer': 'Identified a regional carrier delay pattern that reduced late deliveries by 17%.'}],
                'I love turning messy operational tables into clear weekly insights for product teams.',
            ),
            (
                'Backend Engineer (Python/Django)',
                Application.STATUS_UNDER_REVIEW,
                [{'question': 'Describe a slow SQL query or API bottleneck you diagnosed and fixed.', 'answer': 'Added composite indexes on reporting tables, cutting execution time from 4.2s to 210ms.'}],
                'Looking to grow from analytics engineering into backend Python systems.',
            ),
            (
                'Analytics Engineer',
                Application.STATUS_SHORTLISTED,
                [{'question': 'Describe how you validate data quality before shipping a dashboard.', 'answer': 'Automated row-count, null-rate, and reconciliation checks inside daily Python runs.'}],
                'Strong SQL/Python background ready to own self-serve analytics models.',
            ),
        ]:
            app, created = Application.objects.get_or_create(
                user=karthik,
                job=created_jobs[job_title],
                defaults={
                    'resume': karthik_resume,
                    'applicant_name': 'Karthik Menon',
                    'applicant_phone': '+91 98840 77889',
                    'cover_letter': cover,
                    'answers': answers,
                    'status': status_val,
                    'applied_at': now - timedelta(days=3),
                },
            )
            if created:
                ApplicationHistory.objects.create(
                    application=app,
                    status=Application.STATUS_APPLIED,
                    note='Application submitted',
                    created_at=now - timedelta(days=3),
                )

        # Upcoming interviews for Ananya (always in the future relative to seed run!)
        if not Interview.objects.filter(user=ananya).exists():
            start_one = (now + timedelta(days=2)).replace(hour=11, minute=0, second=0, microsecond=0)
            Interview.objects.create(
                user=ananya,
                application=ananya_apps.get('Full Stack Developer'),
                title='Technical interview — Full Stack Developer',
                company_name='Velan Cloud Labs',
                starts_at=start_one,
                ends_at=start_one + timedelta(hours=1),
                mode=Interview.MODE_VIDEO,
                location='https://meet.example.com/velan-fullstack',
                notes='Prepare to walk through a React + Django architecture diagram and SQL indexing choices.',
                status=Interview.STATUS_SCHEDULED,
            )
            start_two = (now + timedelta(days=5)).replace(hour=15, minute=30, second=0, microsecond=0)
            Interview.objects.create(
                user=ananya,
                application=ananya_apps.get('Frontend Engineer (React)'),
                title='Hiring manager conversation',
                company_name='Kaveri Systems',
                starts_at=start_two,
                ends_at=start_two + timedelta(minutes=45),
                mode=Interview.MODE_VIDEO,
                location='https://meet.example.com/kaveri-frontend',
                notes='Ask about the design system roadmap and quarterly product goals.',
                status=Interview.STATUS_SCHEDULED,
            )

        # Notifications for Ananya
        if not Notification.objects.filter(user=ananya).exists():
            Notification.objects.bulk_create([
                Notification(
                    user=ananya,
                    type=Notification.TYPE_INTERVIEW,
                    title='Upcoming interview: Velan Cloud Labs',
                    message='Technical interview for Full Stack Developer is coming up in 2 days. Review your notes ahead of time.',
                    is_read=False,
                    created_at=now - timedelta(hours=4),
                ),
                Notification(
                    user=ananya,
                    type=Notification.TYPE_APPLICATION,
                    title='Shortlisted at Kaveri Systems',
                    message='Your application for Frontend Engineer (React) has moved to Shortlisted.',
                    is_read=False,
                    created_at=now - timedelta(days=1),
                ),
                Notification(
                    user=ananya,
                    type=Notification.TYPE_JOB_ALERT,
                    title='New Germany match: Frontend Platform Engineer',
                    message='Nordic Mobility GmbH posted a Berlin role matching 5 of your profile skills.',
                    is_read=False,
                    created_at=now - timedelta(days=2),
                ),
                Notification(
                    user=ananya,
                    type=Notification.TYPE_GENERAL,
                    title='SSC CGL 2026 deadline reminder',
                    message='Confirm eligibility criteria and upload supporting certificates on ssc.gov.in before the closing date.',
                    is_read=True,
                    created_at=now - timedelta(days=3),
                ),
            ])

        if not Notification.objects.filter(user=recruiter_kaveri).exists():
            Notification.objects.create(
                user=recruiter_kaveri,
                type=Notification.TYPE_APPLICATION,
                title='New applicant for Data Analyst',
                message='Karthik Menon applied for Data Analyst.',
                is_read=False,
                created_at=now - timedelta(hours=6),
            )

        # ------------------------------------------------------------------
        # 6. Career Roadmaps (4 roadmaps x 5 milestones)
        # ------------------------------------------------------------------
        roadmaps_data = [
            {
                'title': 'Full Stack Web Developer',
                'category': 'private',
                'duration': '6 months',
                'order': 1,
                'description': 'Build production-ready web apps from accessible frontend interfaces to scalable REST APIs and deployment.',
                'milestones': [
                    ('Modern HTML, CSS & Responsive Layouts', 'Master semantic markup, Flexbox, CSS Grid, and WCAG accessibility basics.', '3 weeks', ['HTML', 'CSS']),
                    ('JavaScript & TypeScript Foundations', 'Work comfortably with async/await, DOM APIs, state modeling, and strict TypeScript types.', '5 weeks', ['JavaScript', 'TypeScript']),
                    ('React & Component Architecture', 'Design reusable hooks, routing, API data loading, and clean component testing.', '6 weeks', ['React', 'Git']),
                    ('Backend APIs with Python & Django', 'Model relational schemas, JWT authentication, DRF serializers, and file uploads.', '6 weeks', ['Python', 'Django', 'SQL']),
                    ('Deployment, Cloud & Portfolio Launch', 'Ship two full-stack apps with CI checks, environment config, and polished case studies.', '4 weeks', ['AWS', 'Git']),
                ],
            },
            {
                'title': 'Data Analyst',
                'category': 'private',
                'duration': '4 months',
                'order': 2,
                'description': 'Move from spreadsheets to SQL modeling, Python analysis, and executive storytelling.',
                'milestones': [
                    ('Spreadsheet Modeling & KPI Framing', 'Build pivot tables, lookup formulas, and clean executive summary sheets.', '2 weeks', ['Excel', 'Communication']),
                    ('SQL Querying & Joins', 'Write window functions, CTEs, cohort aggregations, and performance-aware queries.', '4 weeks', ['SQL']),
                    ('Python for Data Wrangling', 'Clean messy CSVs and automate recurring metrics with pandas and notebooks.', '4 weeks', ['Python', 'Data analysis']),
                    ('Dashboards & Storytelling', 'Translate raw findings into crisp charts and actionable recommendations.', '3 weeks', ['Tableau', 'Communication']),
                    ('End-to-End Analytics Capstone', 'Publish a documented analysis portfolio project with business takeaways.', '3 weeks', ['SQL', 'Python', 'Data analysis']),
                ],
            },
            {
                'title': 'Product Designer (UX/UI)',
                'category': 'private',
                'duration': '5 months',
                'order': 3,
                'description': 'Develop user research habits, interaction design craft, and component systems for web and mobile products.',
                'milestones': [
                    ('UX Research & Problem Framing', 'Conduct user interviews, affinity mapping, and journey maps to uncover real friction.', '3 weeks', ['User research', 'Communication']),
                    ('Information Architecture & Wireflows', 'Structure navigation, task flows, and low-fidelity prototypes quickly.', '3 weeks', ['Figma', 'User research']),
                    ('Visual Design & Typography', 'Apply hierarchy, spacing scales, contrast ratios, and accessible color palettes.', '4 weeks', ['Figma', 'CSS']),
                    ('Design Systems & Developer Handoff', 'Build auto-layout variants, tokens, and responsive specs engineers love.', '5 weeks', ['Figma', 'HTML', 'CSS']),
                    ('Portfolio Case Studies', 'Present three end-to-end projects highlighting constraints, iterations, and outcomes.', '5 weeks', ['Communication', 'User research']),
                ],
            },
            {
                'title': 'SSC CGL & Bank PO Preparation',
                'category': 'government',
                'duration': '6 months',
                'order': 4,
                'description': 'A structured weekly plan covering Quantitative Aptitude, Reasoning, English, and General Awareness.',
                'milestones': [
                    ('Syllabus Mapping & Baseline Mock', 'Download official notifications, note exam patterns, and take one diagnostic mock test.', '2 weeks', ['Project management']),
                    ('Quantitative Aptitude Core', 'Build speed in arithmetic, percentages, data interpretation, algebra, and geometry.', '7 weeks', ['Data analysis', 'Excel']),
                    ('Logical Reasoning & Puzzles', 'Practice seating arrangements, syllogisms, coding-decoding, and blood relations daily.', '6 weeks', ['Communication']),
                    ('English Comprehension & Grammar', 'Strengthen reading comprehension, error spotting, vocabulary, and descriptive writing.', '5 weeks', ['Communication']),
                    ('Full-Length Mocks & Revision', 'Take timed mocks twice weekly, log weak areas, and review current affairs capsules.', '4 weeks', ['Project management']),
                ],
            },
        ]

        first_roadmap_milestones = []
        for rm_spec in roadmaps_data:
            rm, _ = CareerRoadmap.objects.update_or_create(
                title=rm_spec['title'],
                defaults={
                    'category': rm_spec['category'],
                    'duration': rm_spec['duration'],
                    'order': rm_spec['order'],
                    'description': rm_spec['description'],
                },
            )
            for idx, (m_title, m_desc, m_dur, m_skills) in enumerate(rm_spec['milestones'], start=1):
                ms, _ = RoadmapMilestone.objects.update_or_create(
                    roadmap=rm,
                    order=idx,
                    defaults={
                        'title': m_title,
                        'description': m_desc,
                        'duration': m_dur,
                        'skills': m_skills,
                    },
                )
                if rm_spec['order'] == 1:
                    first_roadmap_milestones.append(ms)

        # Mark first 2 milestones complete for Ananya
        for ms in first_roadmap_milestones[:2]:
            MilestoneProgress.objects.get_or_create(
                user=ananya,
                milestone=ms,
                defaults={'completed': True, 'completed_at': now - timedelta(days=14)},
            )

        self.stdout.write(self.style.SUCCESS(
            f'Seed complete! Users: {User.objects.count()} | '
            f'Companies: {Company.objects.count()} | '
            f'Jobs: {Job.objects.count()} | '
            f'Applications: {Application.objects.count()} | '
            f'Interviews: {Interview.objects.count()} | '
            f'Roadmaps: {CareerRoadmap.objects.count()} '
            f'({RoadmapMilestone.objects.count()} milestones)'
        ))
        self.stdout.write('Demo credentials:')
        self.stdout.write('  Job Seeker: ananya.rao@example.com / Theadal@2026')
        self.stdout.write('  Job Seeker: karthik.menon@example.com / Theadal@2026')
        self.stdout.write('  Employer:   hr@kaveritech.example / Theadal@2026')
        self.stdout.write('  Employer:   talent@velancloud.example / Theadal@2026')
        self.stdout.write('  Admin:      admin@theadal.example / Admin@2026')
