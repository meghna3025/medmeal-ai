import nlp from 'compromise';

// Predefined lists to help the parser
const MEDICINES = [
  'amoxicillin', 'metformin', 'lisinopril', 'levothyroxine', 'warfarin', 
  'atorvastatin', 'aspirin', 'ibuprofen', 'paracetamol', 'antibiotic', 
  'insulin', 'statin', 'penicillin'
];

const FOODS = [
  'milk', 'cheese', 'yogurt', 'juice', 'alcohol', 'caffeine', 'coffee', 
  'grapefruit', 'banana', 'orange', 'spinach', 'kale', 'soy', 'walnut', 
  'fiber', 'tea', 'apple', 'rice', 'bread', 'mango', 'whisky', 'whiskey', 'curd'
];

/**
 * Intelligent parsing of natural language sentences to extract 
 * medicine names and food items.
 */
export const extractEntities = async (text) => {
  if (!text) return { medicine: '', food: '' };
  const lowerText = text.toLowerCase().replace(/[?.!,]/g, ' ');
  const doc = nlp(lowerText);
  const words = lowerText.split(/\s+/).filter(Boolean);
  const normalizedText = ` ${lowerText} `;

  console.log('[NLP] Raw transcript:', text);
  
  const medicineCueWords = ['took', 'taking', 'had', 'prescribed', 'using', 'on'];
  const foodCueWords = ['eat', 'drink', 'have', 'consume', 'with', 'want'];
  const stopWords = new Set([
    'i', 'can', 'while', 'after', 'before', 'now', 'please', 'to', 'the', 'a', 'an', 'and', 'or', 'is', 'am'
  ]);

  const findEntityNearCue = (cues, dictionary, maxLookAhead = 6) => {
    for (let i = 0; i < words.length; i += 1) {
      if (!cues.includes(words[i])) continue;

      const phraseWindow = words.slice(i + 1, i + 1 + maxLookAhead).join(' ');
      for (const dictValue of dictionary) {
        const escaped = dictValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const exactWordRegex = new RegExp(`\\b${escaped}\\b`, 'i');
        if (exactWordRegex.test(phraseWindow)) {
          console.log('[NLP] Cue-based match:', {
            cue: words[i],
            candidate: dictValue,
            window: phraseWindow
          });
          return dictValue;
        }
      }

      // fallback to first non-stopword token after cue
      for (let j = i + 1; j < Math.min(words.length, i + 1 + maxLookAhead); j += 1) {
        const candidate = words[j]?.replace(/[^a-z]/g, '') || '';
        if (!candidate || stopWords.has(candidate)) continue;
        if (candidate.length >= 3) {
          console.log('[NLP] Cue token fallback:', { cue: words[i], candidate });
          return candidate;
        }
      }
    }
    return '';
  };

  // 1. Cue-word extraction first (most reliable for conversational voice input)
  let detectedMed = findEntityNearCue(medicineCueWords, MEDICINES, 8);
  let detectedFood = findEntityNearCue(foodCueWords, FOODS, 8);

  // 2. Dictionary scan fallback
  if (!detectedMed) {
    MEDICINES.forEach((med) => {
      const medRegex = new RegExp(`\\b${med}\\b`, 'i');
      if (medRegex.test(normalizedText)) detectedMed = med;
    });
  }

  if (!detectedFood) {
    FOODS.forEach((food) => {
      const foodRegex = new RegExp(`\\b${food}\\b`, 'i');
      if (foodRegex.test(normalizedText)) detectedFood = food;
    });
  }

  // 3. NLP noun fallback (conservative)
  if (!detectedMed || !detectedFood) {
    const nouns = doc.nouns().out('array').map((n) => n.toLowerCase());
    console.log('[NLP] Noun fallback candidates:', nouns);

    if (!detectedMed) {
      detectedMed = nouns.find((n) => MEDICINES.includes(n)) || detectedMed;
    }
    if (!detectedFood) {
      detectedFood = nouns.find((n) => FOODS.includes(n)) || detectedFood;
    }
  }

  // 4. Prevent duplicate extraction across medicine and food fields
  if (detectedMed && detectedFood && detectedMed === detectedFood) {
    console.log('[NLP] Duplicate entity detected; clearing food field:', detectedFood);
    detectedFood = '';
  }

  // 5. Fail-safe: if food extraction fails, keep medicine and leave food empty
  if (!detectedFood && detectedMed) {
    console.log('[NLP] Food not detected. Keeping medicine only.', { medicine: detectedMed });
  }

  console.log('[NLP] Final extraction:', {
    medicine: detectedMed,
    food: detectedFood
  });

  return {
    medicine: detectedMed.charAt(0).toUpperCase() + detectedMed.slice(1),
    food: detectedFood.charAt(0).toUpperCase() + detectedFood.slice(1)
  };
};

/**
 * Checks if a string is likely a natural language sentence rather than a keyword.
 */
export const isSentence = (text) => {
  const sentenceMarkers = [' i ', ' i\'m ', ' am ', ' with ', ' after ', ' taking ', ' having ', ' eat ', ' and '];
  const words = text.trim().split(/\s+/).length;
  return words > 2 || sentenceMarkers.some(marker => text.toLowerCase().includes(marker));
};
