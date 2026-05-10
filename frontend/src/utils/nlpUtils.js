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
  'fiber', 'tea', 'apple', 'rice', 'bread', 'mango'
];

/**
 * Intelligent parsing of natural language sentences to extract 
 * medicine names and food items.
 */
export const extractEntities = async (text) => {
  if (!text) return { medicine: '', food: '' };
  const doc = nlp(text.toLowerCase());
  
  let detectedMed = '';
  let detectedFood = '';

  // 1. Try to find medicines using the predefined list
  MEDICINES.forEach(med => {
    if (text.toLowerCase().includes(med)) {
      detectedMed = med;
    }
  });

  // 2. Try to find foods using the predefined list
  FOODS.forEach(food => {
    if (text.toLowerCase().includes(food)) {
      detectedFood = food;
    }
  });

  // 3. Fallback to NLP nouns if not found in list
  if (!detectedMed || !detectedFood) {
    const nouns = doc.nouns().out('array');
    
    // Heuristic: If we found one in the list, the other is likely another noun
    if (detectedMed && !detectedFood) {
      detectedFood = nouns.find(n => n !== detectedMed && !['i', 'planning', 'time', 'dose'].includes(n)) || '';
    } else if (!detectedMed && detectedFood) {
      detectedMed = nouns.find(n => n !== detectedFood && !['i', 'planning', 'time', 'dose'].includes(n)) || '';
    } else if (!detectedMed && !detectedFood) {
      // Very basic fallback
      detectedMed = nouns[0] || '';
      detectedFood = nouns[1] || '';
    }
  }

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
