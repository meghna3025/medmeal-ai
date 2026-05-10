import sys
import os
# Add the project root to sys.path to ensure 'backend' is found
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from backend.models.schemas import (
    InteractionRequest, InteractionResponse, 
    PrescriptionScanRequest, PrescriptionScanResponse,
    VoiceQueryRequest, VoiceQueryResponse
)
from backend.services.interaction_service import InteractionService
from backend.services.ai_service import AIService
from backend.services.vision_service import VisionService
from backend.services.voice_service import VoiceService
import os
from dotenv import load_dotenv

load_dotenv()

import time
from fastapi import FastAPI, HTTPException, Depends, Request
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("MediMeal-API")

app = FastAPI(title="MediMeal AI API", version="1.0.0")

@app.middleware("http")
async def log_requests(request: Request, call_next):
    start_time = time.time()
    response = await call_next(request)
    duration = time.time() - start_time
    logger.info(f"API: {request.method} {request.url.path} - Status: {response.status_code} - Duration: {duration:.2f}s")
    return response

# CORS for frontend integration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize Services
kb_path = os.path.join(os.path.dirname(__file__), "data", "knowledge_base.json")
interaction_service = InteractionService(kb_path)
ai_service = AIService()
vision_service = VisionService()
voice_service = VoiceService()

@app.get("/")
async def root():
    return {"message": "MediMeal AI Backend is Running", "status": "Online"}

@app.post("/check-interaction", response_model=InteractionResponse)
async def check_interaction(request: InteractionRequest):
    # 1. Get raw interaction data from KB
    result = interaction_service.check_interaction(
        request.medicine_name, 
        request.food_item, 
        request.health_condition
    )
    
    # 2. Enhance with AI Explanation if enabled
    if ai_service.enabled:
        result['explanation'] = await ai_service.generate_explanation(result, request.language)
        
    return result

@app.post("/parse-voice-query", response_model=VoiceQueryResponse)
async def parse_voice_query(request: VoiceQueryRequest):
    try:
        logger.info(f"Parsing voice query: {len(request.audio_text)} chars")
        result = await voice_service.parse_query(request.audio_text)
        result["original_query"] = request.audio_text
        return result
    except Exception as e:
        logger.error(f"Voice Query Parsing Failed: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Backend AI processing failed: {str(e)}")

@app.post("/scan-prescription", response_model=PrescriptionScanResponse)
async def scan_prescription(request: PrescriptionScanRequest):
    try:
        logger.info("Prescription scan requested (Base64 payload)")
        result = await vision_service.scan_prescription(request.image_b64)
        logger.info(f"Scan complete. Medicines found: {len(result.get('extracted_medicines', []))}")
        return result
    except Exception as e:
        logger.error(f"Prescription Scan Failed: {str(e)}")
        raise HTTPException(status_code=500, detail=f"OCR Service failed: {str(e)}")

@app.get("/multilingual-welcome/{language}")
async def get_welcome(language: str):
    message = voice_service.get_multilingual_welcome(language)
    return {"welcome_message": message}

# Serve Static Files (Production)
dist_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend", "dist")
if os.path.exists(dist_path):
    app.mount("/assets", StaticFiles(directory=os.path.join(dist_path, "assets")), name="assets")

    @app.get("/{full_path:path}")
    async def serve_frontend(full_path: str):
        # If the path looks like an API call, it will be handled by the route handlers above
        # because those are registered first.
        # Otherwise, serve index.html for SPA routing.
        return FileResponse(os.path.join(dist_path, "index.html"))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
