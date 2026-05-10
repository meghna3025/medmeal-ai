import os
import google.generativeai as genai
from typing import Dict, Any, Optional

class VoiceService:
    def __init__(self):
        api_key = os.getenv("GOOGLE_API_KEY")
        if api_key:
            genai.configure(api_key=api_key)
            self.model = genai.GenerativeModel('gemini-1.5-flash')
            self.enabled = True
        else:
            self.enabled = False

    async def parse_query(self, audio_text: str) -> Dict[str, Optional[str]]:
        """
        Parses a spoken query like 'Can I eat mango after taking Metformin?'
        to extract medicine and food entities.
        """
        if not self.enabled:
            # Simple heuristic parsing for mock/demo
            text = audio_text.lower()
            # This is a very basic mock
            return {
                "medicine": "Metformin" if "metformin" in text else None,
                "food": "Mango" if "mango" in text else None,
                "original_query": audio_text
            }

        prompt = f"""
        Extract the primary medicine name and the food/drink item from the following user query.
        
        Query: "{audio_text}"
        
        Guidelines:
        1. "Medicine" should be the name of the drug or antibiotic.
        2. "Food" should be the item they are planning to consume.
        3. Return ONLY a valid JSON object.
        4. If not found, use null.
        
        Format: {{"medicine": "string or null", "food": "string or null"}}
        """
        
        try:
            response = self.model.generate_content(prompt)
            # Basic cleanup of response text if it contains markdown
            clean_json = response.text.replace('```json', '').replace('```', '').strip()
            import json
            return json.loads(clean_json)
        except Exception as e:
            print(f"Voice Parsing Error: {e}")
            return {"medicine": None, "food": None, "original_query": audio_text}
            
    def get_multilingual_welcome(self, lang: str) -> str:
        welcomes = {
            "English": "Welcome to MediMeal AI. How can I help you today?",
            "Hindi": "MediMeal AI में आपका स्वागत है। मैं आपकी कैसे मदद कर सकता हूँ?",
            "Kannada": "MediMeal AI ಗೆ ಸುಸ್ವಾಗತ. ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?",
            "Telugu": "MediMeal AIకి స్వాగతం. నేను మీకు ఎలా సహాయం చేయగలను?",
            "Tamil": "MediMeal AI-க்கு உங்களை வரவேற்கிறோம். நான் உங்களுக்கு எப்படி உதவ முடியும்?"
        }
        return welcomes.get(lang, welcomes["English"])
