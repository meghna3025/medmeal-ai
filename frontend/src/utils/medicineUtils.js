/**
 * Reliable extraction of medicine names from OCR text using strict regex rules only.
 * This intentionally avoids fuzzy matching to reduce false positives.
 */
export const extractMedicinesFromText = (lines = [], rawText = '') => {
  const KNOWN_MEDICINES = [
    'amoxicillin',
    'paracetamol',
    'pantoprazole',
    'levocetirizine',
    'vitamin d3',
    'azithromycin',
    'rabeprazole',
    'montelukast',
    'cetirizine',
    'omeprazole',
    'dolo',
    'calcium'
  ];

  const normalizeText = (value = '') =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const toTitleCase = (value = '') =>
    value
      .split(' ')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ');

  const levenshteinDistance = (a = '', b = '') => {
    const aa = a.toLowerCase();
    const bb = b.toLowerCase();
    const matrix = Array.from({ length: aa.length + 1 }, () => new Array(bb.length + 1).fill(0));
    for (let i = 0; i <= aa.length; i += 1) matrix[i][0] = i;
    for (let j = 0; j <= bb.length; j += 1) matrix[0][j] = j;
    for (let i = 1; i <= aa.length; i += 1) {
      for (let j = 1; j <= bb.length; j += 1) {
        const cost = aa[i - 1] === bb[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost
        );
      }
    }
    return matrix[aa.length][bb.length];
  };

  const MEDICINE_CORRECTIONS = {
    hamoxicillin: 'amoxicillin',
    amoxycillin: 'amoxicillin',
    evocetirizine: 'levocetirizine',
    levocetrizine: 'levocetirizine',
    levocitirizine: 'levocetirizine',
    pantaprazole: 'pantoprazole',
    paracitamol: 'paracetamol',
    vitamin3: 'vitamin d3',
    vitamind3: 'vitamin d3'
  };

  const normalizeCandidateFromText = (candidate = '', lineConfidence = 100) => {
    const normalizedCandidate = normalizeText(candidate);
    if (!normalizedCandidate) return '';

    const similarity = (a = '', b = '') => {
      const distance = levenshteinDistance(a, b);
      const maxLen = Math.max(a.length, b.length) || 1;
      return 1 - distance / maxLen;
    };

    // First apply high-confidence direct OCR typo fixes.
    const directCorrection = MEDICINE_CORRECTIONS[normalizedCandidate];
    if (directCorrection) {
      const score = similarity(normalizedCandidate, directCorrection);
      if (score >= 0.8 && (lineConfidence ?? 100) <= 85) {
        console.log('[OCR] Corrected OCR token:', {
          original: normalizedCandidate,
          corrected: directCorrection,
          score,
          lineConfidence
        });
        return directCorrection;
      }
    }

    // Dictionary-backed correction only when very similar and confidence is low.
    let bestKnown = '';
    let bestScore = 0;
    KNOWN_MEDICINES.forEach((known) => {
      const score = similarity(normalizedCandidate, known);
      const firstLetterPenalty =
        normalizedCandidate?.[0] && known?.[0] && normalizedCandidate[0] !== known[0] ? 0.04 : 0;
      const adjustedScore = score - firstLetterPenalty;
      if (adjustedScore > bestScore) {
        bestScore = adjustedScore;
        bestKnown = known;
      }
    });

    const lowConfidence = (lineConfidence ?? 100) <= 70;
    const highSimilarity = bestScore >= 0.86;
    if (lowConfidence && highSimilarity) {
      console.log('[OCR] Dictionary correction applied:', {
        original: normalizedCandidate,
        corrected: bestKnown,
        score: bestScore,
        lineConfidence
      });
      return bestKnown;
    }

    return normalizedCandidate;
  };

  const safeLines = Array.isArray(lines) ? lines : [];
  const lineTextFromBlocks = safeLines
    .map((line) => line?.text?.trim())
    .filter(Boolean)
    .join('\n');
  const sourceText = `${rawText || ''}\n${lineTextFromBlocks || ''}`.trim();

  console.log('[OCR] extractMedicinesFromText start');
  console.log('[OCR] lines count:', safeLines?.length ?? 0);
  console.log('[OCR] source text length:', sourceText?.length ?? 0);

  if (!sourceText) {
    console.log('[OCR] No source text available for extraction.');
    return [];
  }

  const triggerRegex = /\b(\d+\s*)?(mg|mcg|ml|g|tablet|tab|capsule|cap|syrup|iu)\b/i;
  const parsedLineObjects = [];
  safeLines.forEach((lineObj) => {
    const lineText = lineObj?.text?.trim();
    if (!lineText) return;
    parsedLineObjects.push({
      text: lineText.replace(/[\t\r]+/g, ' ').replace(/\s+/g, ' ').trim(),
      confidence: lineObj?.confidence ?? 100
    });
  });

  const fallbackLines = (rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({
      text: line.replace(/[\t\r]+/g, ' ').replace(/\s+/g, ' ').trim(),
      confidence: 55
    }));

  const lineMap = new Map();
  [...parsedLineObjects, ...fallbackLines].forEach((item) => {
    const key = normalizeText(item?.text || '');
    if (!key) return;
    const existing = lineMap.get(key);
    if (!existing || (item?.confidence ?? 0) > (existing?.confidence ?? 0)) {
      lineMap.set(key, item);
    }
  });
  const parsedLines = Array.from(lineMap.values());

  const candidatesMap = new Map();
  const addCandidate = (name = '', line = '', reason = '', lineConfidence = 100) => {
    const cleaned = name
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned || cleaned.length < 3) {
      console.log('[OCR] Rejected candidate (too short/empty):', { name, line, reason });
      return;
    }

    const normalized = normalizeCandidateFromText(cleaned, lineConfidence);
    const finalName = toTitleCase(normalized || cleaned);
    const key = finalName.toLowerCase();

    if (!candidatesMap.has(key)) {
      candidatesMap.set(key, { name: finalName, sourceLine: line, reason });
      console.log('[OCR] Candidate accepted:', { name: finalName, reason, line, lineConfidence });
    }
  };

  console.log('[OCR] Parsed OCR lines:', parsedLines.map((l) => ({ text: l.text, confidence: l.confidence })));

  parsedLines.forEach((lineObj, index) => {
    const line = lineObj?.text || '';
    const lineConfidence = lineObj?.confidence ?? 100;
    if (!triggerRegex.test(line)) return;

    const normalizedLine = line
      .replace(/^\s*[\d.)-]+\s*/, '')
      .replace(/^[^\w]+/, '')
      .trim();

    // Supports variants:
    // - Amoxicillin 500 mg
    // - Paracetamol 650mg
    // - CETIRIZINE 10 MG
    const beforeDoseMatch = normalizedLine.match(
      /^([A-Za-z][A-Za-z0-9\s-]{1,80}?)\s*(?:\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*)?(?:mg|mcg|ml|g|tablet|tab|capsule|cap|syrup|injection|inj|iu)\b/i
    );

    if (beforeDoseMatch?.[1]) {
      addCandidate(beforeDoseMatch[1], line, `line-regex-${index + 1}`, lineConfidence);
    } else {
      console.log('[OCR] Rejected line (trigger found, no medicine pattern match):', {
        lineNumber: index + 1,
        line,
        lineConfidence
      });
    }
  });

  const finalResults = Array.from(candidatesMap.values());
  console.log('[OCR] Final medicine candidates:', finalResults);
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
    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const contrast = 1.55;
      const adjusted = Math.max(0, Math.min(255, (gray - 128) * contrast + 128));
      const thresholded = adjusted > 140 ? 255 : 0;
      data[i] = thresholded;
      data[i + 1] = thresholded;
      data[i + 2] = thresholded;
    }

    // Light denoise pass: remove isolated black pixels
    for (let y = 1; y < canvas.height - 1; y += 1) {
      for (let x = 1; x < canvas.width - 1; x += 1) {
        const idx = (y * canvas.width + x) * 4;
        if (data[idx] !== 0) continue;
        let blackNeighbors = 0;
        for (let yy = -1; yy <= 1; yy += 1) {
          for (let xx = -1; xx <= 1; xx += 1) {
            if (yy === 0 && xx === 0) continue;
            const n = ((y + yy) * canvas.width + (x + xx)) * 4;
            if (data[n] === 0) blackNeighbors += 1;
          }
        }
        if (blackNeighbors <= 1) {
          data[idx] = 255;
          data[idx + 1] = 255;
          data[idx + 2] = 255;
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/jpeg', 1.0);
  } catch (err) {
    console.error("Preprocessing error:", err);
    throw new Error("Image processing failed.", { cause: err });
  }
};

/**
 * Generate OCR variants with focus on the middle prescription body.
 */
export const buildOcrImageVariants = (imageElement) => {
  try {
    const applyEnhancement = (canvas) => {
      const context = canvas.getContext('2d');
      if (!context) return canvas.toDataURL('image/jpeg', 1.0);
      const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      for (let i = 0; i < data.length; i += 4) {
        const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const contrast = 1.6;
        const adjusted = Math.max(0, Math.min(255, (gray - 128) * contrast + 128));
        const thresholded = adjusted > 145 ? 255 : 0;
        data[i] = thresholded;
        data[i + 1] = thresholded;
        data[i + 2] = thresholded;
      }
      context.putImageData(imageData, 0, 0);
      return canvas.toDataURL('image/jpeg', 1.0);
    };

    const variants = [];
    const fullProcessed = preprocessImage(imageElement);
    variants.push({ label: 'full-processed', image: fullProcessed, priority: 2 });

    const cropCanvas = document.createElement('canvas');
    const cropCtx = cropCanvas.getContext('2d');
    if (!cropCtx) return variants;

    const sourceWidth = imageElement.width;
    const sourceHeight = imageElement.height;
    const startY = Math.floor(sourceHeight * 0.24);
    const cropHeight = Math.floor(sourceHeight * 0.56);

    cropCanvas.width = sourceWidth;
    cropCanvas.height = cropHeight;
    cropCtx.drawImage(
      imageElement,
      0,
      startY,
      sourceWidth,
      cropHeight,
      0,
      0,
      sourceWidth,
      cropHeight
    );

    variants.unshift({
      label: 'middle-body-processed',
      image: applyEnhancement(cropCanvas),
      priority: 1
    });

    console.log('[OCR] Generated image variants:', variants.map((v) => v.label));
    return variants;
  } catch (err) {
    console.error('[OCR] Failed to build OCR variants:', err);
    return [{ label: 'fallback-original', image: imageElement?.src || '', priority: 3 }];
  }
};

export const getMedicineFocusedTextFromOcr = (lines = [], rawText = '') => {
  const safeLines = Array.isArray(lines) ? lines : [];
  const triggerRegex = /\b(\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*)?(mg|mcg|ml|g|tablet|tab|capsule|cap|syrup|iu|inj|injection)\b/i;
  const rejectLineRegex = /\b(clinic|hospital|doctor|dr\.?|address|phone|reg|registration|age|gender|patient)\b/i;

  const lineTexts = safeLines
    .filter((line) => (line?.confidence ?? 0) >= 25)
    .map((line) => line?.text?.trim())
    .filter(Boolean)
    .map((line) => line.replace(/\s+/g, ' ').trim());

  const fallbackTexts = (rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/\s+/g, ' ').trim());

  const merged = [...lineTexts, ...fallbackTexts];
  const selected = merged.filter((line) => {
    if (rejectLineRegex.test(line)) return false;
    if (triggerRegex.test(line)) return true;
    // Keep lines with likely medicine-like pattern before dosage got lost.
    return /^\s*[\d.)-]*\s*[A-Za-z][A-Za-z0-9\s-]{3,}\s*$/.test(line);
  });

  const unique = Array.from(new Set(selected));
  console.log('[OCR] Parsed medicine-focused lines:', unique);
  return unique.join('\n');
};
