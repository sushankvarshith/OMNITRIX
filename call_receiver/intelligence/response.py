"""
Dynamic Natural Spoken Response Builder.
No fixed IVR menus. Adapts to language, persona, confirmed slots, and missing information.
"""
from __future__ import annotations

from typing import Any

from call_receiver.intelligence.nlu import NLUResult
from call_receiver.memory.session import CallSessionMemory


def build_spoken_reply(
    *,
    nlu: NLUResult,
    session: CallSessionMemory,
    owner_name: str,
    supported_languages: list[str],
    approved_knowledge: list[dict[str, Any]],
) -> tuple[str, str]:
    """
    Returns (spoken_reply_text, next_language).
    Clarifies at most ONE missing detail per turn and honors supported languages honestly.
    """
    target_lang = nlu.language
    if target_lang not in supported_languages:
        # Honest fallback when provider cannot support e.g. Telugu live voice
        if target_lang in {"te", "hi"} and "en" in supported_languages:
            target_lang = "en"

    if nlu.wants_closing:
        if target_lang == "te" and "te" in supported_languages:
            return f"కాల్ చేసినందుకు ధన్యవాదాలు. నేను ఈ వివరాలను {owner_name} నివేదికలో చేర్చుతాను. నమస్కారం.", target_lang
        if target_lang == "hi" and "hi" in supported_languages:
            return f"कॉल करने के लिए धन्यवाद। मैंने ये सभी विवरण {owner_name} की रिपोर्ट में जोड़ दिए हैं। नमस्ते।", target_lang
        dt = session.confirmed_slots.get("date_time")
        venue = session.confirmed_slots.get("venue")
        parts = []
        if dt:
            parts.append(f"time {dt}")
        if venue:
            parts.append(f"venue {venue}")
        summary_ack = f" Noted {', '.join(parts)}." if parts else ""
        return f"Thank you for calling.{summary_ack} I will include these details in {owner_name}'s report. Goodbye.", target_lang

    if nlu.category == "suspected_spam":
        return f"Thank you for reaching out, {owner_name} is not taking promotional calls right now. Have a good day.", target_lang

    if nlu.reply_suggestion:
        return nlu.reply_suggestion, target_lang

    # Intelligent contextual fallback response (English / Hindi / Telugu hints)
    if session.corrections:
        latest_corr = session.corrections[-1]
        ack = f"Got it, updated {latest_corr['slot'].replace('_', ' ')} to {latest_corr['updated']}."
        if "venue" in nlu.missing_info and "venue" not in session.confirmed_slots:
            return f"{ack} Will it still be at the same location?", target_lang
        return f"{ack} Anything else I should include for {owner_name}?", target_lang

    if "meeting_reschedule" in nlu.intents or "appointment" in nlu.intents:
        if "venue" in nlu.missing_info and not session.confirmed_slots.get("venue"):
            return "Sure, I'll pass that on. Will it be at the same location?", target_lang
        return f"Thank you. I've noted those details for {owner_name}. Is there anything else you'd like to add?", target_lang

    if "delivery_coordination" in nlu.intents:
        return f"Thanks for letting us know. I'll notify {owner_name} about the delivery update—is there a drop-off note to include?", target_lang

    if "recruitment_inquiry" in nlu.intents:
        if not session.confirmed_slots.get("caller_name"):
            return f"Thank you for calling for {owner_name}. May I have your name and company to pass along?", target_lang
        return f"Thank you. I've noted the opportunity details for {owner_name}. When would you like a callback?", target_lang

    if approved_knowledge and any(w in " ".join(nlu.intents).lower() for w in ("general", "inquiry")):
        kb_snippet = approved_knowledge[0]["content"][:160].rstrip(".")
        return f"{kb_snippet}. Would you like me to leave a message for {owner_name} as well?", target_lang

    if "caller_name" in nlu.missing_info and not session.confirmed_slots.get("caller_name"):
        if target_lang == "te" and "te" in supported_languages:
            return f"నమస్కారం, నేను {owner_name} గారి కోసం సందేశాన్ని తీసుకోగలను. దయచేసి మీ పేరు మరియు పూర్తి వివరాలు చెప్పగలరా?", target_lang
        if target_lang == "hi" and "hi" in supported_languages:
            return f"जी, मैं {owner_name} के लिए आपका संदेश ले सकता हूँ। कृपया अपना नाम और विवरण बताएं?", target_lang
        return f"Sure, I can pass a message to {owner_name}. May I ask who is calling and any details you'd like shared?", target_lang

    if target_lang == "te" and "te" in supported_languages:
        return f"అర్థమైంది, నేను {owner_name} కోసం ఈ సందేశాన్ని నోట్ చేసుకున్నాను. ఇంకా ఏదైనా చెప్పాలా లేదా కాల్ బ్యాక్ సమయం ఉందా?", target_lang

    if target_lang == "hi" and "hi" in supported_languages:
        return f"जी, मैंने आपका संदेश नोट कर लिया है। क्या {owner_name} को कुछ और बताना है?", target_lang

    return f"Got it, I've noted that for {owner_name}. Is there anything else or a preferred callback time?", target_lang
