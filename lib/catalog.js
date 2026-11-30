// Master Unified Catalog with Integer Paise (₹1 = 100 paise) and Rupee Display Prices
const MENU_CATALOG = {
  // Customer-UI items
  'item-samosa': {
    id: 'item-samosa',
    name: { en: 'Crispy Punjabi Samosas (2 pcs)', hi: 'पंजाबी समोसे (2 पीस)', mr: 'पंजाबी समोसे (2 नग)' },
    price: 9000, // paise = ₹90
    price_rupees: 90,
    category: 'starters',
    station: 'Grill',
    veg: true,
    stock: 25,
    addons: [
      { id: 'add-chutney', name: { en: 'Extra Mint Chutney', hi: 'अतिरिक्त पुदीना चटनी', mr: 'जादा पुदिना चटणी' }, price: 2000 }
    ]
  },
  'item-paneer-tikka': {
    id: 'item-paneer-tikka',
    name: { en: 'Tandoori Paneer Tikka', hi: 'तंदूरी पनीर टिक्का', mr: 'तंदुरी पनीर टिक्का' },
    price: 28000, // paise = ₹280
    price_rupees: 280,
    category: 'starters',
    station: 'Tandoor',
    veg: true,
    stock: 20,
    addons: [
      { id: 'add-cheese', name: { en: 'Extra Cheese Dip', hi: 'चीज डिप', mr: 'चीज डीप' }, price: 4000 }
    ]
  },
  'item-butter-chicken': {
    id: 'item-butter-chicken',
    name: { en: 'Classic Butter Chicken', hi: 'क्लासिक बटर चिकन', mr: 'क्लासिक बटर चिकन' },
    price: 38000, // paise = ₹380
    price_rupees: 380,
    category: 'mains',
    station: 'Grill',
    veg: false,
    stock: 15,
    addons: [
      { id: 'add-gravy', name: { en: 'Extra Makhani Gravy', hi: 'मखनी ग्रेवी', mr: 'मखनी ग्रेव्ही' }, price: 6000 }
    ]
  },
  'item-dal-makhani': {
    id: 'item-dal-makhani',
    name: { en: 'Dal Makhani Handi', hi: 'दाल मखनी हांडी', mr: 'दाल मखनी हांडी' },
    price: 24000, // paise = ₹240
    price_rupees: 240,
    category: 'mains',
    station: 'Grill',
    veg: true,
    stock: 30,
    addons: [
      { id: 'add-butter', name: { en: 'Desi Butter Cube', hi: 'देसी मक्खन', mr: 'देशी लोणी' }, price: 2000 }
    ]
  },
  'item-butter-naan': {
    id: 'item-butter-naan',
    name: { en: 'Butter Garlic Naan', hi: 'बटर गार्लिक नान', mr: 'बटर लसूण नान' },
    price: 6500, // paise = ₹65
    price_rupees: 65,
    category: 'breads',
    station: 'Tandoor',
    veg: true,
    stock: 50,
    addons: []
  },
  'item-dum-biryani': {
    id: 'item-dum-biryani',
    name: { en: 'Awadhi Dum Biryani', hi: 'अवधी दम बिरयानी', mr: 'अवधी दम बिर्याणी' },
    price: 32000, // paise = ₹320
    price_rupees: 320,
    category: 'mains',
    station: 'Grill',
    veg: false,
    stock: 18,
    addons: [
      { id: 'add-raita', name: { en: 'Burani Garlic Raita', hi: 'बूंदिया रायता', mr: 'बुंदी रायता' }, price: 4000 }
    ]
  },
  'item-gulab-jamun': {
    id: 'item-gulab-jamun',
    name: { en: 'Warm Gulab Jamun with Rabri', hi: 'गरम गुलाब जामुन रबड़ी के साथ', mr: 'गरम गुलाब जामुन रबडीसोबत' },
    price: 14000, // paise = ₹140
    price_rupees: 140,
    category: 'desserts',
    station: 'Dessert',
    veg: true,
    stock: 25,
    addons: []
  },
  'item-mango-lassi': {
    id: 'item-mango-lassi',
    name: { en: 'Royal Alphonso Mango Lassi', hi: 'शाही आम लस्सी', mr: 'शाही आंबा लस्सी' },
    price: 12000, // paise = ₹120
    price_rupees: 120,
    category: 'drinks',
    station: 'Bar',
    veg: true,
    stock: 40,
    addons: []
  },
  'item-kids-cheesy-fries': {
    id: 'item-kids-cheesy-fries',
    name: { en: 'Kids Cheesy Crispy Bites', hi: 'किड्स चीज़ी बाइट्स', mr: 'किड्स चीझी बाईट्स' },
    price: 11000, // paise = ₹110
    price_rupees: 110,
    category: 'kids',
    station: 'Grill',
    veg: true,
    stock: 20,
    addons: []
  },

  // Staff-ops and Legacy items (m1-m12)
  'm1': {
    id: 'm1',
    name: { en: 'Paneer Butter Masala', hi: 'पनीर बटर मसाला', mr: 'पनीर बटर मसाला' },
    price: 28000,
    price_rupees: 280,
    category: 'mains',
    station: 'Grill',
    veg: true,
    stock: 18,
    addons: []
  },
  'm2': {
    id: 'm2',
    name: { en: 'Butter Naan', hi: 'बटर नान', mr: 'बटर नान' },
    price: 6000,
    price_rupees: 60,
    category: 'breads',
    station: 'Tandoor',
    veg: true,
    stock: 45,
    addons: []
  },
  'm3': {
    id: 'm3',
    name: { en: 'Chicken Biryani', hi: 'चिकन बिरयानी', mr: 'चिकन बिर्याणी' },
    price: 32000,
    price_rupees: 320,
    category: 'mains',
    station: 'Grill',
    veg: false,
    stock: 12,
    addons: []
  },
  'm4': {
    id: 'm4',
    name: { en: 'Veg Biryani', hi: 'वेज बिरयानी', mr: 'व्हेज बिर्याणी' },
    price: 26000,
    price_rupees: 260,
    category: 'mains',
    station: 'Grill',
    veg: true,
    stock: 8,
    addons: []
  },
  'm5': {
    id: 'm5',
    name: { en: 'Garlic Naan', hi: 'गार्लिक नान', mr: 'लसूण नान' },
    price: 7000,
    price_rupees: 70,
    category: 'breads',
    station: 'Tandoor',
    veg: true,
    stock: 25,
    addons: []
  },
  'm6': {
    id: 'm6',
    name: { en: 'Mango Lassi', hi: 'मैंगो लस्सी', mr: 'आंबा लस्सी' },
    price: 9000,
    price_rupees: 90,
    category: 'drinks',
    station: 'Bar',
    veg: true,
    stock: 20,
    addons: []
  },
  'm7': {
    id: 'm7',
    name: { en: 'Dal Makhani', hi: 'दाल मखनी', mr: 'दाल मखनी' },
    price: 22000,
    price_rupees: 220,
    category: 'mains',
    station: 'Grill',
    veg: true,
    stock: 15,
    addons: []
  },
  'm8': {
    id: 'm8',
    name: { en: 'Kadhai Paneer', hi: 'कड़ाही पनीर', mr: 'कढई पनीर' },
    price: 29000,
    price_rupees: 290,
    category: 'mains',
    station: 'Grill',
    veg: true,
    stock: 10,
    addons: []
  },
  'm9': {
    id: 'm9',
    name: { en: 'Jeera Rice', hi: 'जीरा राइस', mr: 'जिरे भात' },
    price: 12000,
    price_rupees: 120,
    category: 'mains',
    station: 'Grill',
    veg: true,
    stock: 22,
    addons: []
  },
  'm10': {
    id: 'm10',
    name: { en: 'Gulab Jamun', hi: 'गुलाब जामुन', mr: 'गुलाब जाम' },
    price: 8000,
    price_rupees: 80,
    category: 'desserts',
    station: 'Dessert',
    veg: true,
    stock: 35,
    addons: []
  },
  'm11': {
    id: 'm11',
    name: { en: 'Tandoori Chicken', hi: 'तंदूरी चिकन', mr: 'तंदुरी चिकन' },
    price: 35000,
    price_rupees: 350,
    category: 'mains',
    station: 'Tandoor',
    veg: false,
    stock: 9,
    addons: []
  },
  'm12': {
    id: 'm12',
    name: { en: 'Masala Chai', hi: 'मसाला चाय', mr: 'मसाला चहा' },
    price: 4000,
    price_rupees: 40,
    category: 'drinks',
    station: 'Bar',
    veg: true,
    stock: 60,
    addons: []
  }
};

function getCatalogItem(itemId) {
  if (!itemId) return null;
  if (MENU_CATALOG[itemId]) return MENU_CATALOG[itemId];
  // Check by lowercase
  const lower = String(itemId).toLowerCase();
  for (const [k, v] of Object.entries(MENU_CATALOG)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

function getCatalogList() {
  return Object.values(MENU_CATALOG);
}

module.exports = {
  MENU_CATALOG,
  getCatalogItem,
  getCatalogList
};
