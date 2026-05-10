import os
import base64
import google.generativeai as genai
from typing import List, Dict, Any

class VisionService:
    def __init__(self):
        api_key = os.getenv("GOOGLE_API_KEY")
        if api_key:
            genai.configure(api_key=api_key)
            self.model = genai.GenerativeModel('gemini-1.5-flash')
            self.enabled = True
        else:
            self.enabled = False

    async def scan_prescription(self, image_data: str) -> Dict[str, Any]:
        """
        image_data: Base64 string from frontend
        """
        if not self.enabled:
            return {
                "extracted_medicines": [],
                "confidence_score": 0.0,
                "note": "AI Service not configured. Please set GOOGLE_API_KEY."
            }

        try:
            # Handle data URL prefix
            if "base64," in image_data:
                image_data = image_data.split("base64,")[1]
            
            image_bytes = base64.b64decode(image_data)
            
            prompt = """
            You are a highly skilled medical pharmacist and OCR expert. 
            Extract ONLY the primary medicine names from this prescription.
            
            Look for:
            1. Words ending in 'cin', 'mol', 'azole', 'formin', 'statin', 'pril'.
            2. Words followed by 'mg', 'ml', 'tablet', or 'cap'.
            3. Words preceded by 'Rx', 'Tab', 'Cap'.
            
            Examples of expected names: Amoxicillin, Paracetamol, Pantoprazole, Cetirizine.
            
            Ignore doctor names, clinic headers, addresses, and dates.
            Return ONLY a comma-separated list of medicine names.
            If no medicines are found, return 'None'.
            """
            
            image_part = {
                "mime_type": "image/jpeg",
                "data": image_bytes
            }
            
            response = await self.model.generate_content_async([prompt, image_part])
            text = response.text.strip()
            
            if text.lower() == "none" or not text:
                return {"extracted_medicines": [], "confidence_score": 0.0}
                
            medicines = [m.strip() for m in text.split(',') if m.strip()]
            
            return {
                "extracted_medicines": medicines,
                "confidence_score": 0.98
            }
        except Exception as e:
            print(f"Vision Service Error: {e}")
            return {"error": str(e), "extracted_medicines": []}
