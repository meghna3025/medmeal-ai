/**
 * Simplified and reliable utilities for processing OCR text and extracting medicine names.
 */

// Basic dictionary for fuzzy matching (kept but used leniently)
const MEDICINE_DICTIONARY = [
  'amoxicillin', 'paracetamol', 'pantoprazole', 'cetirizine',
  'metformin', 'lisinopril', 'levothyroxine', 'warfarin', 
  'atorvastatin', 'aspirin', 'ibuprofen', 'insulin', 'penicillin'
];

/**
 * Intelligent extraction of medicine names from OCR lines using Regex and Lenient Matching.
 */
export const extractMedicinesFromText = (lines) => {
  if (!lines || !Array.isArray(lines)) {
    console.warn("OCR: lines is not a valid array", lines);
    return [];
  }

  // 1. Log COMPLETE RAW OCR TEXT
  const fullRawText = lines.map(l => l.text).join('\n');
  console.log("--- FULL RAW OCR START ---");
  console.log(fullRawText);
  console.log("--- FULL RAW OCR END ---");
  
  const detected = new Map();

  // 2. Regex for common dosage patterns: [MedicineName] [Dosage] [Unit]
  // e.g. "Amoxicillin 500 mg", "Paracetamol 650mg"
  const medicineRegex = /([A-Z][a-zA-Z]{3,})\s+(\d+)\s*(mg|ml|mcg|g|tab|cap)/gi;

  lines.forEach(line => {
    const text = line?.text?.trim() || "";
    if (!text) return;

    // A. Direct Regex Extraction (Highest Priority)
    let match;
    const regexClone = new RegExp(medicineRegex); // Clone to reset lastIndex
    while ((match = regexClone.exec(text)) !== null) {
      const candidate = match[1].charAt(0).toUpperCase() + match[1].slice(1).toLowerCase();
      console.log(`  [Regex Match] Found candidate: ${candidate} from line: "${text}"`);
      detected.set(candidate.toLowerCase(), {
        name: candidate,
        weight: 200 + (line.confidence || 0),
        reason: 'Regex Dosage Match'
      });
    }

    // B. Word-based Fallback (Lenient)
    const tokens = text.split(/[\s,.;:]+/);
    tokens.forEach((token) => {
      const cleanToken = token.replace(/[^a-zA-Z]/g, '');
      if (cleanToken.length < 5) return;

      const lowerToken = cleanToken.toLowerCase();
      
      // Check dictionary with very high tolerance
      MEDICINE_DICTIONARY.forEach(dictMed => {
        if (lowerToken.includes(dictMed) || dictMed.includes(lowerToken)) {
          const candidate = dictMed.charAt(0).toUpperCase() + dictMed.slice(1);
          if (!detected.has(dictMed)) {
            console.log(`  [Dictionary Match] Found candidate: ${candidate} from token: "${token}"`);
            detected.set(dictMed, {
              name: candidate,
              weight: 150 + (line.confidence || 0),
              reason: 'Dictionary Substring'
            });
          }
        }
      });

      // Suffix check as last resort
      const suffixes = ['cin', 'mol', 'azole', 'formin', 'pril', 'statin'];
      if (suffixes.some(s => lowerToken.endsWith(s)) && !detected.has(lowerToken)) {
        const candidate = cleanToken.charAt(0).toUpperCase() + cleanToken.slice(1).toLowerCase();
        console.log(`  [Suffix Match] Found candidate: ${candidate} from token: "${token}"`);
        detected.set(lowerToken, {
          name: candidate,
          weight: 100 + (line.confidence || 0),
          reason: 'Suffix Heuristic'
        });
      }
    });
  });

  // 3. Final Lenient Pass: If still nothing, check for ANY dictionary medicine in the FULL text
  if (detected.size === 0) {
    console.log("No regex/suffix matches, trying global dictionary substring match...");
    MEDICINE_DICTIONARY.forEach(dictMed => {
      if (fullRawText.toLowerCase().includes(dictMed)) {
        const candidate = dictMed.charAt(0).toUpperCase() + dictMed.slice(1);
        console.log(`  [Global Match] Found candidate: ${candidate}`);
        detected.set(dictMed, {
          name: candidate,
          weight: 50,
          reason: 'Global Substring'
        });
      }
    });
  }

  const finalResults = Array.from(detected.values())
    .sort((a, b) => b.weight - a.weight);

  console.log("--- FINAL EXTRACTION RESULTS ---", finalResults);
  return finalResults;
};

/**
 * Robust Image Preprocessing for Tesseract.
 */
export const preprocessImage = (imageElement) => {
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    
    // Scale up for small text
    const scale = 2.0;
    canvas.width = imageElement.width * scale;
    canvas.height = imageElement.height * scale;
    
    ctx.drawImage(imageElement, 0, 0, canvas.width, canvas.height);
    
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    
    // Simple high-contrast grayscale
    for (let i = 0; i < data.length; i += 4) {
      const avg = (data[i] + data[i+1] + data[i+2]) / 3;
      const val = avg < 128 ? 0 : 255;
      data[i] = data[i+1] = data[i+2] = val;
    }
    
    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/jpeg', 1.0);
  } catch (err) {
    console.error("Preprocessing error:", err);
    throw new Error("Image processing failed.");
  }
};
