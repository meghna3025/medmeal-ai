import { useState, useRef } from 'react';
import axios from 'axios';

// Set global axios defaults
axios.defaults.timeout = 30000; // 30 seconds timeout for AI responses
import { 
  ShieldAlert, 
  ShieldCheck, 
  Info, 
  Mic, 
  Camera, 
  Search, 
  History,
  AlertCircle,
  Clock,
  RefreshCw,
  Copy
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { createWorker } from 'tesseract.js';
import toast from 'react-hot-toast';
import { extractEntities, isSentence } from './utils/nlpUtils';
import { extractMedicinesFromText, buildOcrImageVariants, getMedicineFocusedTextFromOcr } from './utils/medicineUtils';

const configuredApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const resolveApiUrl = (path) => {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (configuredApiBase) {
    return `${configuredApiBase}${normalizedPath}`;
  }
  // In Vite dev, use proxy (/api -> localhost:8000). In production served by backend, call direct backend routes.
  return window.location.port === '5173' ? `/api${normalizedPath}` : normalizedPath;
};

const App = () => {
  const [medicine, setMedicine] = useState('');
  const [food, setFood] = useState('');
  const [condition, setCondition] = useState('General');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [, setHistory] = useState([]);
  const [isListening, setIsListening] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [detectedMeds, setDetectedMeds] = useState([]);
  const [extractedText, setExtractedText] = useState('');
  const [originalImagePreview, setOriginalImagePreview] = useState('');
  const fileInputRef = useRef(null);

  const handleCheck = async (e) => {
    e?.preventDefault();
    if (!medicine || !food) return;

    setLoading(true);
    setError(null);
    try {
      const payload = {
        medicine_name: medicine,
        food_item: food,
        health_condition: condition
      };
      const requestUrl = resolveApiUrl('/check-interaction');
      console.log('[API] POST request:', { url: requestUrl, payload });
      const response = await axios.post(requestUrl, payload);
      console.log('[API] Response received:', {
        status: response?.status,
        data: response?.data
      });
      setResult(response.data);
      setHistory(prev => [response.data, ...prev.slice(0, 4)]);
    } catch (err) {
      const status = err?.response?.status;
      const responseDetail = err?.response?.data?.detail || err?.response?.data?.message;
      const errorCode = err?.code;
      const requestUrl = resolveApiUrl('/check-interaction');

      console.error('[API] Interaction request failed:', {
        url: requestUrl,
        payload: {
          medicine_name: medicine,
          food_item: food,
          health_condition: condition
        },
        status,
        code: errorCode,
        response: err?.response?.data,
        message: err?.message
      });

      let message = 'Interaction check failed.';
      if (status === 404) {
        message = `API endpoint not found (404): ${requestUrl}`;
      } else if (status === 408 || errorCode === 'ECONNABORTED') {
        message = 'Backend timeout: request took too long.';
      } else if (status === 0 || errorCode === 'ERR_NETWORK') {
        message = 'Network/CORS error: unable to reach backend.';
      } else if (status && responseDetail) {
        message = `Backend error (${status}): ${responseDetail}`;
      } else if (status) {
        message = `Backend error (${status}): unable to process interaction request.`;
      } else if (err?.message?.toLowerCase?.().includes('network')) {
        message = 'Network error: backend unreachable or blocked.';
      } else if (err?.message) {
        message = `Request failed: ${err.message}`;
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleNLPInput = async (text) => {
    if (!isSentence(text)) return;

    const loadingToast = toast.loading('Intelligent parsing...');
    try {
      // 1. Try local extraction first
      const localResult = await extractEntities(text);
      
      // 2. If local extraction is incomplete or ambiguous, use backend AI (Gemini)
      if (!localResult.medicine || !localResult.food) {
        const requestUrl = resolveApiUrl('/parse-voice-query');
        console.log('[API] POST request:', { url: requestUrl, payload: { audio_text: text } });
        const response = await axios.post(requestUrl, { audio_text: text });
        console.log('[API] Response received:', { status: response?.status, data: response?.data });
        if (response.data.medicine) localResult.medicine = response.data.medicine;
        if (response.data.food) localResult.food = response.data.food;
      }

      if (localResult.medicine) setMedicine(localResult.medicine);
      if (localResult.food) setFood(localResult.food);

      if (localResult.medicine && localResult.food) {
        toast.success(`Detected: ${localResult.medicine} & ${localResult.food}`, { id: loadingToast });
      } else {
        toast.dismiss(loadingToast);
      }
    } catch (err) {
      console.error("NLP Error:", err);
      toast.dismiss(loadingToast);
    }
  };

  const startVoiceInput = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error("Voice recognition not supported in this browser.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.onstart = () => {
      setIsListening(true);
      toast('Listening...', { icon: '🎙️', id: 'voice-toast' });
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setMedicine(transcript);
      handleNLPInput(transcript);
      toast.success(`Recognized: ${transcript}`, { id: 'voice-toast' });
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error === 'not-allowed') {
        toast.error("Microphone permission denied.");
      } else {
        toast.error("Speech not detected. Please try again.");
      }
    };

    recognition.onend = () => setIsListening(false);
    recognition.start();
  };

  const handleFileUpload = async (e) => {
    const file = e?.target?.files?.[0];
    if (!file) {
      console.log('[OCR] No file selected.');
      return;
    }

    if (!file?.type?.startsWith('image/')) {
      toast.error('Please upload an image file only.');
      console.error('[OCR] Invalid file type:', file?.type);
      if (e?.target) e.target.value = '';
      return;
    }

    setIsScanning(true);
    setDetectedMeds([]);
    setExtractedText('');
    const loadingToast = toast.loading('Initializing OCR...');
    let worker = null;

    try {
      console.log('[OCR] Upload started');
      console.log('[OCR] File details:', {
        name: file?.name,
        size: file?.size,
        type: file?.type
      });
      
      // 1. Load Image
      const img = new Image();
      const reader = new FileReader();
      
      console.log('[OCR] Reading selected file...');
      const imageData = await new Promise((resolve, reject) => {
        reader.onload = (event) => {
          console.log('[OCR] FileReader completed.');
          resolve(event?.target?.result);
        };
        reader.onerror = () => {
          console.error('[OCR] FileReader failed.');
          reject(new Error("Failed to read file."));
        };
        reader.readAsDataURL(file);
      });

      console.log('[OCR] Loading image into memory...');
      await new Promise((resolve, reject) => {
        img.onload = () => {
          console.log('[OCR] Image loaded with size:', img?.width, img?.height);
          resolve();
        };
        img.onerror = () => {
          console.error('[OCR] Failed to decode image.');
          reject(new Error("Failed to load image into memory."));
        };
        img.src = imageData;
      });
      setOriginalImagePreview(imageData);

      // 2. Build OCR variants (body-first + full image)
      console.log('[OCR] Building OCR variants for body-focused extraction...');
      toast.loading('Processing image...', { id: loadingToast });
      let variants = [];
      try {
        variants = buildOcrImageVariants(img);
      } catch (preprocessErr) {
        console.warn('[OCR] Variant build failed, falling back to original image:', preprocessErr);
        variants = [{ label: 'fallback-original', image: imageData, priority: 3 }];
      }
      if ((variants?.length ?? 0) === 0) {
        variants = [{ label: 'fallback-original', image: imageData, priority: 3 }];
      }
      console.log('[OCR] OCR variants ready:', variants.map((variant) => variant?.label));

      // 3. OCR Execution (Modern Worker Pattern)
      console.log('[OCR] Starting Tesseract worker...');
      toast.loading('Running OCR...', { id: loadingToast });
      worker = await createWorker('eng', 1, {
        logger: (msg) => {
          const percent = Math.round((msg?.progress ?? 0) * 100);
          console.log('[OCR][Progress]', msg?.status, `${percent}%`);
        }
      });
      
      let finalLines = [];
      let fullRawText = '';
      for (const variant of variants) {
        try {
          console.log(`[OCR] Running OCR on variant: ${variant?.label}`);
          const ocrResult = await worker.recognize(variant?.image || imageData, {
            tessedit_pageseg_mode: '6',
            preserve_interword_spaces: '1',
            tessjs_create_hocr: '0',
            tessjs_create_tsv: '0'
          });
          const variantLines = ocrResult?.data?.lines ?? [];
          const variantText = (ocrResult?.data?.text ?? '').trim();

          console.log('[OCR] Variant OCR result:', {
            label: variant?.label,
            lineCount: variantLines?.length ?? 0,
            textLength: variantText?.length ?? 0
          });

          finalLines.push(...variantLines);
          if (variantText) {
            fullRawText += `${fullRawText ? '\n' : ''}[${variant?.label}]\n${variantText}`;
          }
        } catch (variantErr) {
          console.error('[OCR] Variant OCR failed:', variant?.label, variantErr);
        }
      }

      // Final fallback on original image if all variants failed
      if ((finalLines?.length ?? 0) === 0 && !fullRawText.trim()) {
        console.log('[OCR] All variant OCR attempts empty; retrying on original image...');
        const fallbackResult = await worker.recognize(imageData);
        finalLines = fallbackResult?.data?.lines ?? [];
        fullRawText = (fallbackResult?.data?.text ?? '').trim();
      }
      const rawOcrText = fullRawText.trim();
      console.log('[OCR] Combined OCR lines count:', finalLines?.length ?? 0);
      console.log('[OCR] Combined OCR text length:', rawOcrText?.length ?? 0);
      console.log('[OCR] Raw combined OCR output:', rawOcrText);

      const medicineFocusedText = getMedicineFocusedTextFromOcr(finalLines, rawOcrText);
      console.log('[OCR] Medicine-focused OCR output:', medicineFocusedText);

      setExtractedText(medicineFocusedText || rawOcrText || '');

      let candidates = [];
      try {
        console.log('[OCR] Extracting medicine candidates from OCR text...');
        candidates = extractMedicinesFromText(finalLines, medicineFocusedText || rawOcrText || '') || [];
      } catch (extractErr) {
        console.error('[OCR] Extraction failed:', extractErr);
      }
      
      const medsFound = (candidates ?? []).map((item) => item?.name).filter(Boolean);
      console.log('[OCR] Candidate medicines:', medsFound);
      
      if ((medsFound?.length ?? 0) > 0) {
        setDetectedMeds(medsFound);
        toast.success(`OCR complete. ${medsFound.length} medicine candidate(s) found.`, { id: loadingToast });
      } else if ((medicineFocusedText || rawOcrText)) {
        toast.success('OCR complete. Review text and select medicine manually.', { id: loadingToast });
      } else {
        toast.error('No text detected. Please upload a clearer prescription image.', { id: loadingToast });
      }
    } catch (err) {
      console.error('[OCR] Critical flow error:', err);
      toast.error(`Scan failed: ${err?.message || 'Unknown OCR error'}`, { id: loadingToast });
    } finally {
      if (worker) {
        try {
          await worker.terminate();
          console.log('[OCR] Worker terminated.');
        } catch (terminateErr) {
          console.error('[OCR] Worker termination failed:', terminateErr);
        }
      }
      setIsScanning(false);
      if (e?.target) e.target.value = '';
    }
  };

  const handleCopyExtractedText = async () => {
    if (!extractedText?.trim()) {
      toast.error('No extracted text to copy.');
      return;
    }

    try {
      await navigator.clipboard.writeText(extractedText);
      toast.success('Extracted text copied.');
      console.log('[OCR] Extracted text copied to clipboard.');
    } catch (copyErr) {
      console.error('[OCR] Clipboard copy failed:', copyErr);
      toast.error('Copy failed. Please copy manually from the text box.');
    }
  };

  const getRiskColor = (level) => {
    switch (level) {
      case 'Dangerous': return 'text-error bg-error/10 border-error/20';
      case 'Caution': return 'text-warning bg-warning/10 border-warning/20';
      default: return 'text-success bg-success/10 border-success/20';
    }
  };

  return (
    <div className="min-h-screen bg-background pb-12">
      {/* Header */}
      <header className="bg-white border-b border-surface-dim sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
              <ShieldCheck className="text-white w-5 h-5" />
            </div>
            <h1 className="text-xl font-display text-primary">MediMeal AI</h1>
          </div>
          <button className="p-2 text-on-surface-variant hover:bg-surface-dim rounded-full">
            <History className="w-5 h-5" />
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-8">
        <div className="grid grid-cols-1 md:grid-cols-1 gap-8">
          
          {/* Search Card */}
          <section className="glass-card p-6">
            <h2 className="text-2xl mb-6">Interaction Checker</h2>
            <form onSubmit={handleCheck} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-semibold opacity-70">Medicine Name</label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-on-surface-variant" />
                    <input 
                      type="text" 
                      placeholder="e.g. Warfarin, Metformin"
                      className="w-full pl-10 pr-4 py-3 bg-surface-container rounded-md border-none focus:ring-2 focus:ring-secondary outline-none"
                      value={medicine}
                      onChange={(e) => setMedicine(e.target.value)}
                      onBlur={(e) => handleNLPInput(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-semibold opacity-70">Food Item</label>
                  <div className="relative">
                    <RefreshCw className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-on-surface-variant" />
                    <input 
                      type="text" 
                      placeholder="e.g. Spinach, Milk"
                      className="w-full pl-10 pr-4 py-3 bg-surface-container rounded-md border-none focus:ring-2 focus:ring-secondary outline-none"
                      value={food}
                      onChange={(e) => setFood(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-2">
                <div 
                  className={`flex items-center gap-2 cursor-pointer transition-all ${isListening ? 'animate-pulse scale-110' : 'hover:scale-105'}`}
                  onClick={startVoiceInput}
                >
                  <Mic className={`w-5 h-5 ${isListening ? 'text-error' : 'text-secondary'}`} />
                  <span className="text-xs opacity-60 italic">{isListening ? 'Listening...' : 'Voice Input'}</span>
                </div>
                <div className="flex items-center gap-2 border-l pl-4 border-surface-dim">
                  <input 
                    type="file" 
                    accept="image/*" 
                    className="hidden" 
                    ref={fileInputRef}
                    onChange={handleFileUpload}
                  />
                  <Camera 
                    className={`w-5 h-5 text-secondary cursor-pointer hover:scale-110 transition-transform ${isScanning ? 'animate-spin' : ''}`} 
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <span className="text-xs opacity-60 italic">{isScanning ? 'Scanning...' : 'Scan Prescription'}</span>
                </div>
              </div>

              {extractedText && (
                <div className="p-3 bg-surface-container-low rounded-md border border-surface-dim mt-2 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-on-surface-variant uppercase block">Detected Text</span>
                    <button
                      type="button"
                      onClick={handleCopyExtractedText}
                      className="text-xs px-2 py-1 rounded border border-surface-dim bg-white hover:border-secondary transition-all flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      Copy
                    </button>
                  </div>
                  <textarea
                    value={extractedText}
                    onChange={(event) => setExtractedText(event.target.value)}
                    className="w-full min-h-28 max-h-72 overflow-y-auto p-3 text-sm bg-white rounded-md border border-surface-dim focus:ring-2 focus:ring-secondary outline-none"
                    placeholder="OCR extracted text will appear here..."
                  />
                  {originalImagePreview && (
                    <div className="pt-2">
                      <span className="text-[10px] uppercase opacity-60 block mb-1">Original Image</span>
                      <img src={originalImagePreview} alt="Original prescription" className="w-full rounded border border-surface-dim" />
                    </div>
                  )}
                </div>
              )}

              {(detectedMeds?.length ?? 0) > 0 && (
                <div className="p-3 bg-secondary/5 rounded-md border border-secondary/10 mt-2">
                  <span className="text-xs font-bold text-secondary uppercase block mb-1">Detected Medicines (Tap to select)</span>
                  <div className="flex flex-wrap gap-2">
                    {detectedMeds.map((med, i) => (
                      <button 
                        key={i}
                        type="button"
                        onClick={() => {
                          setMedicine(med);
                          console.log('[OCR] Medicine selected from chip:', med);
                        }}
                        className={`text-xs px-2 py-1 rounded border transition-all ${medicine === med ? 'bg-secondary text-white border-secondary' : 'bg-white text-on-surface border-surface-dim hover:border-secondary'}`}
                      >
                        {med}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-4 flex items-center justify-between border-t border-surface-dim mt-4">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">Condition:</span>
                  <select 
                    className="bg-surface-container rounded px-2 py-1 text-sm outline-none"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                  >
                    <option>General</option>
                    <option>Diabetes</option>
                    <option>Pregnancy</option>
                    <option>Kidney Disease</option>
                  </select>
                </div>
                <button 
                  type="submit"
                  disabled={loading}
                  className="btn-primary flex items-center gap-2"
                >
                  {loading ? 'Analyzing...' : 'Check Safety'}
                </button>
              </div>
            </form>
          </section>

          {/* Results Area */}
          <AnimatePresence mode="wait">
            {error && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-4 bg-error/10 text-error rounded-lg flex items-center gap-3"
              >
                <AlertCircle className="w-5 h-5" />
                <span>{error}</span>
              </motion.div>
            )}

            {result && !loading && (
              <motion.div 
                key={result.medicine + result.food}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                {/* Score Card */}
                <div className={`p-8 rounded-lg border-2 flex flex-col md:flex-row items-center justify-between gap-6 ${getRiskColor(result.risk_level)}`}>
                  <div className="text-center md:text-left">
                    <h3 className="text-lg opacity-80 uppercase tracking-widest mb-1">Safety Score</h3>
                    <div className="text-6xl font-display font-bold">{result.safety_score}%</div>
                    <div className="mt-2 text-xl font-semibold flex items-center gap-2 justify-center md:justify-start">
                      {result.risk_level === 'Safe' ? <ShieldCheck className="w-6 h-6" /> : <ShieldAlert className="w-6 h-6" />}
                      {result.risk_level} Risk
                    </div>
                  </div>
                  <div className="w-32 h-32 relative flex items-center justify-center">
                    <svg className="w-full h-full transform -rotate-90">
                      <circle cx="64" cy="64" r="58" stroke="currentColor" strokeWidth="8" fill="transparent" className="opacity-20" />
                      <circle 
                        cx="64" cy="64" r="58" stroke="currentColor" strokeWidth="8" fill="transparent" 
                        strokeDasharray={364} 
                        strokeDashoffset={364 - (364 * result.safety_score) / 100}
                        strokeLinecap="round"
                        className="transition-all duration-1000 ease-out"
                      />
                    </svg>
                  </div>
                </div>

                {/* Explanation Card */}
                <div className="glass-card p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-1 p-2 bg-secondary/10 rounded-lg">
                      <Info className="w-5 h-5 text-secondary" />
                    </div>
                    <div>
                      <h3 className="text-lg mb-2">Analysis & Recommendation</h3>
                      <p className="text-on-surface-variant leading-relaxed">
                        {result.explanation}
                      </p>
                    </div>
                  </div>

                  {(result?.side_effects?.length ?? 0) > 0 && (
                    <div className="pl-12 space-y-2">
                      <h4 className="text-sm font-bold uppercase tracking-wider text-error">Possible Side Effects</h4>
                      <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {(result?.side_effects ?? []).map((effect, i) => (
                          <li key={i} className="text-sm flex items-center gap-2">
                            <span className="w-1.5 h-1.5 bg-error rounded-full" />
                            {effect}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="bg-surface-container-low p-4 rounded-lg flex items-center gap-4">
                    <Clock className="w-5 h-5 opacity-60" />
                    <div>
                      <span className="text-xs font-bold uppercase block opacity-50">Timing Recommendation</span>
                      <span className="text-sm font-medium">{result.timing_recommendation}</span>
                    </div>
                  </div>

                  {(result?.safer_alternatives?.length ?? 0) > 0 && (
                    <div className="pt-4 border-t border-surface-dim">
                      <h4 className="text-sm font-bold mb-3">Safer Alternatives</h4>
                      <div className="flex flex-wrap gap-2">
                        {(result?.safer_alternatives ?? []).map((alt, i) => (
                          <span key={i} className="px-3 py-1 bg-success/10 text-success rounded-full text-sm font-medium border border-success/20">
                            {alt}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Emergency Alert */}
                {result.emergency_alert && (
                  <div className="p-6 bg-error text-white rounded-lg shadow-lg flex items-center gap-4">
                    <AlertCircle className="w-10 h-10 animate-pulse" />
                    <div>
                      <h4 className="text-xl font-bold mb-1 underline">EMERGENCY ALERT</h4>
                      <p className="text-sm opacity-90">{result.emergency_alert}</p>
                    </div>
                  </div>
                )}
                
                <p className="text-[10px] text-center opacity-40 px-12 leading-tight">
                  {result.disclaimer}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
};

export default App;
