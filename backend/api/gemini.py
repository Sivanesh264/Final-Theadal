import base64
import json
import struct
import urllib.error
import urllib.request
from typing import Callable

from django.conf import settings

DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'
FALLBACK_GEMINI_MODELS = (
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
)
DEFAULT_TTS_MODEL = 'gemini-2.5-flash-preview-tts'
FALLBACK_TTS_MODELS = (
    'gemini-2.5-flash-preview-tts',
    'gemini-3.1-flash-tts-preview',
    'gemini-3.8-flash-lite-tts',
)


class GeminiAPIError(Exception):
    """Raised when the Gemini API cannot satisfy a request."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def is_gemini_configured() -> bool:
    return bool(getattr(settings, 'GEMINI_API_KEY', '').strip())


def get_gemini_model() -> str:
    return (getattr(settings, 'GEMINI_MODEL', '') or DEFAULT_GEMINI_MODEL).strip()


def get_gemini_tts_model() -> str:
    return (getattr(settings, 'GEMINI_TTS_MODEL', '') or DEFAULT_TTS_MODEL).strip()


def _candidate_models(preferred: str | None = None, fallbacks=FALLBACK_GEMINI_MODELS) -> list[str]:
    ordered = [preferred or get_gemini_model(), *fallbacks]
    result = []
    for name in ordered:
        cleaned = str(name or '').strip()
        if cleaned and cleaned not in result:
            result.append(cleaned)
    return result


def call_gemini_generate(
    payload: dict,
    *,
    preferred_model: str | None = None,
    fallbacks=FALLBACK_GEMINI_MODELS,
    timeout: int = 25,
) -> tuple[dict, str]:
    """Call Gemini generateContent endpoint with automatic model fallback."""
    api_key = getattr(settings, 'GEMINI_API_KEY', '').strip()
    if not api_key:
        raise GeminiAPIError('The AI service is not configured.', status_code=503)

    payload_bytes = json.dumps(payload).encode('utf-8')
    last_error: GeminiAPIError | None = None
    models = _candidate_models(preferred_model, fallbacks)

    for idx, model in enumerate(models):
        endpoint = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
        request = urllib.request.Request(
            endpoint,
            data=payload_bytes,
            headers={
                'Content-Type': 'application/json',
                'x-goog-api-key': api_key,
            },
            method='POST',
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = json.loads(response.read().decode('utf-8'))
            return body, model
        except urllib.error.HTTPError as exc:
            raw_err = ''
            try:
                raw_err = exc.read().decode('utf-8', errors='ignore')
            except Exception:
                pass
            if exc.code in (401, 403):
                raise GeminiAPIError(
                    'The AI service rejected the request. Please contact the administrator.',
                    status_code=502,
                ) from exc
            if exc.code == 429:
                last_error = GeminiAPIError(
                    'AI request limit reached. Please wait a moment and try again.',
                    status_code=429,
                )
                if idx < len(models) - 1:
                    continue
                raise last_error from exc
            if exc.code in (404, 500, 502, 503, 504):
                last_error = GeminiAPIError(
                    'The AI service is temporarily unavailable. Please try again in a moment.',
                    status_code=503,
                )
                continue
            detail = 'AI request failed.'
            try:
                err_body = json.loads(raw_err)
                err_msg = str(err_body.get('error', {}).get('message') or '').strip()
                if 'api key' in err_msg.lower():
                    detail = 'The AI service rejected the request. Please contact the administrator.'
                elif err_msg:
                    detail = err_msg[:240]
            except Exception:
                pass
            raise GeminiAPIError(detail, status_code=502) from exc
        except TimeoutError as exc:
            last_error = GeminiAPIError(
                'The AI took too long to respond. Please try again in a moment.',
                status_code=504,
            )
            continue
        except urllib.error.URLError as exc:
            reason = getattr(exc, 'reason', exc)
            if isinstance(reason, TimeoutError):
                last_error = GeminiAPIError(
                    'The AI took too long to respond. Please try again in a moment.',
                    status_code=504,
                )
                continue
            raise GeminiAPIError(
                'Could not reach the AI service right now. Check your internet connection or firewall settings.',
                status_code=503,
            ) from exc
        except json.JSONDecodeError as exc:
            raise GeminiAPIError('The AI returned an unexpected response.', status_code=502) from exc

    raise last_error or GeminiAPIError('The AI is temporarily unavailable. Please try again.', status_code=503)


def _extract_text_from_body(body: dict) -> str:
    candidates = body.get('candidates') or []
    for candidate in candidates:
        parts = candidate.get('content', {}).get('parts') or []
        texts = [str(part.get('text') or '') for part in parts if part.get('text') and not part.get('thought')]
        combined = ''.join(texts).strip()
        if combined:
            return combined
    return ''


def _strip_json_fences(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith('```'):
        lines = cleaned.splitlines()
        if len(lines) >= 3:
            cleaned = '\n'.join(lines[1:-1]).strip()
        else:
            cleaned = cleaned.strip('`').strip()
    return cleaned


def call_gemini_json(
    *,
    system_instruction: str,
    prompt: str,
    response_schema: dict | None = None,
    temperature: float = 0.25,
    max_output_tokens: int = 1600,
    timeout: int = 25,
) -> tuple[dict, str]:
    """Request structured JSON output from Gemini."""
    gen_config: dict = {
        'temperature': temperature,
        'maxOutputTokens': max_output_tokens,
        'responseMimeType': 'application/json',
    }
    if response_schema:
        gen_config['responseSchema'] = response_schema

    payload = {
        'system_instruction': {'parts': [{'text': system_instruction}]},
        'contents': [{'role': 'user', 'parts': [{'text': prompt}]}],
        'generationConfig': gen_config,
    }
    body, model = call_gemini_generate(payload, timeout=timeout)
    text = _extract_text_from_body(body)
    if not text:
        raise GeminiAPIError('The AI returned an empty structured response.', status_code=502)
    try:
        parsed = json.loads(_strip_json_fences(text))
    except json.JSONDecodeError as exc:
        raise GeminiAPIError('The AI returned malformed JSON. Please retry.', status_code=502) from exc
    if not isinstance(parsed, dict):
        raise GeminiAPIError('The AI returned an unexpected JSON shape.', status_code=502)
    return parsed, model


def run_gemini_tool_agent(
    *,
    system_instruction: str,
    contents: list[dict],
    function_declarations: list[dict],
    tool_executor: Callable[[str, dict], dict],
    max_steps: int = 4,
    temperature: float = 0.3,
    max_output_tokens: int = 1400,
    timeout: int = 25,
) -> tuple[str, list[dict], str]:
    """Run a multi-turn Gemini function-calling agent loop.

    Returns (final_text, tool_trace, used_model).
    """
    convo = list(contents)
    tool_trace: list[dict] = []
    used_model = get_gemini_model()

    # Keep the chosen model consistent across a single multi-turn tool loop
    active_model: str | None = None

    for _step in range(max_steps):
        payload = {
            'system_instruction': {'parts': [{'text': system_instruction}]},
            'contents': convo,
            'tools': [{'functionDeclarations': function_declarations}],
            'toolConfig': {'functionCallingConfig': {'mode': 'AUTO'}},
            'generationConfig': {
                'temperature': temperature,
                'maxOutputTokens': max_output_tokens,
            },
        }
        body, used_model = call_gemini_generate(
            payload,
            preferred_model=active_model,
            timeout=timeout,
        )
        active_model = used_model

        candidates = body.get('candidates') or []
        if not candidates:
            break
        model_content = candidates[0].get('content') or {}
        parts = model_content.get('parts') or []

        function_calls = [part['functionCall'] for part in parts if isinstance(part, dict) and 'functionCall' in part]
        if not function_calls:
            final_text = ''.join(
                str(part.get('text') or '')
                for part in parts
                if isinstance(part, dict) and part.get('text') and not part.get('thought')
            ).strip()
            if final_text:
                return final_text, tool_trace, used_model
            break

        # Preserve exact model turn (including thoughtSignature for Gemini 3.x models)
        convo.append({
            'role': model_content.get('role') or 'model',
            'parts': parts,
        })

        response_parts = []
        for call in function_calls:
            fn_name = str(call.get('name') or '').strip()
            fn_args = call.get('args') if isinstance(call.get('args'), dict) else {}
            try:
                result = tool_executor(fn_name, fn_args)
            except Exception as exc:
                result = {'error': str(exc)[:300]}
            tool_trace.append({
                'tool': fn_name,
                'args': fn_args,
                'ok': 'error' not in result,
            })
            resp_obj: dict = {
                'name': fn_name,
                'response': result,
            }
            if call.get('id'):
                resp_obj['id'] = call['id']
            response_parts.append({'functionResponse': resp_obj})

        convo.append({'role': 'user', 'parts': response_parts})

    # Final synthesis turn without tool calls if max_steps hit
    convo.append({
        'role': 'user',
        'parts': [{
            'text': (
                'Using the tool results already retrieved above, give your concise, accurate final answer '
                'to the recruiter in the same language they used.'
            ),
        }],
    })
    body, used_model = call_gemini_generate(
        {
            'system_instruction': {'parts': [{'text': system_instruction}]},
            'contents': convo,
            'generationConfig': {
                'temperature': temperature,
                'maxOutputTokens': max_output_tokens,
            },
        },
        preferred_model=active_model,
        timeout=timeout,
    )
    return _extract_text_from_body(body), tool_trace, used_model


def _pcm16_to_wav_bytes(pcm_bytes: bytes, sample_rate: int = 24000, channels: int = 1) -> bytes:
    byte_rate = sample_rate * channels * 2
    block_align = channels * 2
    data_size = len(pcm_bytes)
    header = struct.pack(
        '<4sI4s4sIHHIIHH4sI',
        b'RIFF',
        36 + data_size,
        b'WAVE',
        b'fmt ',
        16,
        1,  # PCM
        channels,
        sample_rate,
        byte_rate,
        block_align,
        16,
        b'data',
        data_size,
    )
    return header + pcm_bytes


def synthesize_gemini_tts(
    *,
    text: str,
    voice_name: str = 'Kore',
    timeout: int = 25,
) -> tuple[str, str, str]:
    """Generate spoken audio using Gemini TTS models.

    Returns (audio_base64, mime_type, used_model).
    """
    cleaned = str(text or '').strip()[:1200]
    if not cleaned:
        raise GeminiAPIError('No text provided for voice synthesis.', status_code=400)

    payload = {
        'contents': [{'role': 'user', 'parts': [{'text': cleaned}]}],
        'generationConfig': {
            'responseModalities': ['AUDIO'],
            'speechConfig': {
                'voiceConfig': {
                    'prebuiltVoiceConfig': {'voiceName': voice_name},
                },
            },
        },
    }
    body, model = call_gemini_generate(
        payload,
        preferred_model=get_gemini_tts_model(),
        fallbacks=FALLBACK_TTS_MODELS,
        timeout=timeout,
    )
    candidates = body.get('candidates') or []
    for candidate in candidates:
        parts = candidate.get('content', {}).get('parts') or []
        for part in parts:
            inline = part.get('inlineData') or part.get('inline_data') or {}
            b64_data = inline.get('data')
            mime = str(inline.get('mimeType') or inline.get('mime_type') or 'audio/L16;rate=24000')
            if not b64_data:
                continue
            if 'pcm' in mime.lower() or 'l16' in mime.lower():
                sample_rate = 24000
                for token in mime.split(';'):
                    token = token.strip().lower()
                    if token.startswith('rate='):
                        try:
                            sample_rate = int(token.split('=', 1)[1])
                        except ValueError:
                            pass
                raw_pcm = base64.b64decode(b64_data)
                wav_bytes = _pcm16_to_wav_bytes(raw_pcm, sample_rate=sample_rate)
                return base64.b64encode(wav_bytes).decode('ascii'), 'audio/wav', model
            return b64_data, mime, model

    raise GeminiAPIError('The voice service did not return audio.', status_code=502)


def _format_job_context(jobs: list[dict]) -> str:
    if not jobs:
        return 'No specific job records matched the current query.'
    lines = []
    for idx, job in enumerate(jobs, start=1):
        location = ', '.join(part for part in [job.get('city'), job.get('country')] if part) or 'Flexible'
        skills = [
            item.get('name') if isinstance(item, dict) else str(item)
            for item in (job.get('skills') or [])
        ]
        score = f" | Match: {job['match_score']}%" if job.get('match_score') is not None else ''
        salary = ''
        if job.get('salary_min') or job.get('salary_max'):
            cur = job.get('salary_currency') or 'INR'
            salary = f" | Salary: {job.get('salary_min') or '?'}–{job.get('salary_max') or '?'} {cur}"
        lines.append(
            f"{idx}. {job.get('title')} at {job.get('company_name') or 'Employer'} "
            f"[{job.get('category_display') or job.get('category')}] "
            f"| Location: {location}{salary}{score}"
            + (f" | Skills: {', '.join(skills[:6])}" if skills else '')
        )
    return '\n'.join(lines)


def _format_user_context(user_context: dict | None) -> str:
    if not user_context:
        return 'The user is browsing as a guest (not signed in).'
    parts = [f"Name: {user_context.get('name') or 'Candidate'}"]
    if user_context.get('headline'):
        parts.append(f"Headline: {user_context['headline']}")
    if user_context.get('location'):
        parts.append(f"Location: {user_context['location']}")
    if user_context.get('years_experience') is not None:
        parts.append(f"Years of experience: {user_context['years_experience']}")
    if user_context.get('skills'):
        parts.append(f"Skills: {', '.join(user_context['skills'][:15])}")
    if user_context.get('upcoming_interviews') is not None:
        parts.append(f"Upcoming interviews: {user_context['upcoming_interviews']}")
    if user_context.get('active_applications') is not None:
        parts.append(f"Active applications: {user_context['active_applications']}")
    return '\n'.join(parts)


REPLY_LANGUAGES = {
    'en': 'English',
    'ta': 'Tamil, in Tamil script',
    'tanglish': 'Tanglish (Tamil written in English letters, mixed with English words)',
    'hi': 'Hindi, in Devanagari script',
    'te': 'Telugu, in Telugu script',
    'ml': 'Malayalam, in Malayalam script',
    'kn': 'Kannada, in Kannada script',
}


def generate_career_reply(
    *,
    message: str,
    history: list[dict] | None = None,
    user_context: dict | None = None,
    jobs: list[dict] | None = None,
    language: str = 'en',
    timeout: int = 20,
) -> tuple[str, str]:
    api_key = getattr(settings, 'GEMINI_API_KEY', '').strip()
    if not api_key:
        raise GeminiAPIError('The AI service is not configured.', status_code=503)

    system_text = (
        'You are the Theadal AI Career Assistant, helping job seekers across private, foreign/international, '
        'and government opportunities (plus resume advice, skill gaps, career roadmaps, and interview preparation).\n'
        'Guidelines:\n'
        f'- Always reply in {REPLY_LANGUAGES.get(language, "English")}. Keep job titles and company names as written.\n'
        '- Be warm, concise, practical, and accurate (usually 2–5 sentences or short plain-text bullet points).\n'
        '- Do not use markdown headings or heavy formatting; keep replies clean for a chat bubble.\n'
        '- Only reference specific job openings that appear in the MATCHING JOBS list below—never invent jobs or URLs.\n'
        '- If matching jobs are provided, briefly highlight why they fit or suggest opening the role cards below.\n\n'
        f'USER PROFILE:\n{_format_user_context(user_context)}\n\n'
        f'MATCHING JOBS FROM THEADAL:\n{_format_job_context(jobs or [])}'
    )

    contents = []
    for entry in (history or [])[-8:]:
        if not isinstance(entry, dict):
            continue
        text = str(entry.get('text') or '').strip()
        if not text:
            continue
        role = 'model' if entry.get('from') in ('assistant', 'model') else 'user'
        contents.append({'role': role, 'parts': [{'text': text[:2000]}]})
    contents.append({'role': 'user', 'parts': [{'text': message.strip()[:2000]}]})

    body, model = call_gemini_generate(
        {
            'system_instruction': {'parts': [{'text': system_text}]},
            'contents': contents,
            'generationConfig': {
                'temperature': 0.55,
                'maxOutputTokens': 1024,
            },
        },
        timeout=timeout,
    )
    combined = _extract_text_from_body(body)
    if combined:
        return combined, model
    raise GeminiAPIError('The AI did not return a reply for that prompt. Try rephrasing.', status_code=502)
