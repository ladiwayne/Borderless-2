const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');

let geminiClient = null;
function getGeminiClient() {
  if (!geminiClient && process.env.GEMINI_API_KEY) {
    geminiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

const app = express();
const PORT = 3000;
const DATA_DIRECTORY = process.env.BORDERLESS_DATA_DIR || path.join(__dirname, '.borderless-data');
const DATA_FILE = path.join(DATA_DIRECTORY, 'borderless-data.json');
const UPLOAD_DIR = path.join(DATA_DIRECTORY, 'uploads');
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.csv', '.txt']);
const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/csv',
  'text/plain',
  'application/vnd.ms-excel',
]);
const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};
const ALLOWED_DOC_TYPES = new Set([
  'cac_certificate', 'export_licence', 'references', 'warehouse_photo',
  'contract', 'phytosanitary', 'certificate_of_analysis', 'bill_of_lading',
  'payment_confirmation', 'inspection_report', 'other',
]);
const SESSION_COOKIE = 'borderless_session';
const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const sessions = new Map();
const REACTION_STAT_MAP = {
  like: 'likes',
  comment: 'comments',
  share: 'shares',
  save: 'saves',
  bookmark: 'bookmarks',
};

const commodityImages = {
  avocado: '/assets/avocado.jpg',
  sesame: '/assets/sesame.jpg',
  cashew: '/assets/cashew.jpg',
  rice: '/assets/rice.jpg',
  cocoa: '/assets/cocoa.jpg',
  maize: '/assets/maize.jpg',
  coffee: '/assets/coffee.jpg',
  pineapple: '/assets/pineapple.jpg',
  pulses: '/assets/pulses.jpg',
};

app.use(express.json({ limit: '10mb' }));
app.get('/trades.html', (_req, res) => res.redirect(301, '/opportunities.html'));
app.get('/simulation.html', (_req, res) => res.redirect(301, '/index.html'));
app.use('/assets/aistudio', express.static(path.join(__dirname, 'public', 'assets', 'aistudio')));
app.use(express.static(path.join(__dirname)));

const marketplaceProducts = [
  { id: 'p1', name: 'Hass Avocado', exporter: 'Danson Tanzania', grade: 'Grade A', country: 'Tanzania', region: 'east-africa', price: 1250, image: commodityImages.avocado, order: 1 },
  { id: 'p2', name: 'White Sesame', exporter: 'Northstar Exporters', grade: '99.5% purity', country: 'Nigeria', region: 'west-africa', price: 740, image: commodityImages.sesame, order: 2 },
  { id: 'p3', name: 'Raw Cashew', exporter: 'Benin Agro Alliance', grade: 'W240', country: 'Benin', region: 'west-africa', price: 980, image: commodityImages.cashew, order: 3 },
  { id: 'p4', name: 'Long Grain Rice', exporter: 'Lazio Grain Co', grade: 'Export ready', country: 'Italy', region: 'mediterranean', price: 640, image: commodityImages.rice, order: 4 },
  { id: 'p5', name: 'Fermented Cocoa', exporter: 'Kampala Cacao', grade: 'Premium beans', country: 'Uganda', region: 'east-africa', price: 1450, image: commodityImages.cocoa, order: 5 },
  { id: 'p6', name: 'Yellow Maize', exporter: 'Rift Valley Produce', grade: 'Feed grade', country: 'Kenya', region: 'east-africa', price: 560, image: commodityImages.maize, order: 6 }
];

const rfqs = [
  { id: 'r1', buyerBusinessId: 'b13', buyerName: 'Dubai FoodLink Imports', role: 'buyer', status: 'live', isDemo: true, qty: 40, order: 1, title: 'White sesame seed, 40 MT, FOB Lagos', description: 'Need inspection certificate, moisture profile, and delivery in the requested window.', locationLabel: 'Nigeria → UAE', origin: 'Nigeria', destination: 'UAE', targetPrice: 740, currency: 'USD', incoterm: 'FOB', assignedSuppliers: [{ businessId: 'b3', name: 'Northstar Exporters', reason: 'Verified Nigerian exporter with sesame capacity.' }, { businessId: 'b22', name: 'Kaduna Sesame Cooperative', reason: 'Verified grower group with matching product and available volume.' }, { businessId: 'b23', name: 'Kano Grain Exporters', reason: 'Verified exporter with sesame lots and export documentation.' }], quotes: [], daysLabel: 'Pilot example · accepting matched exporter quotes' },
  { id: 'r2', role: 'exporter', status: 'archived', qty: 15, order: 2, title: 'Looking for reefer logistics partner for avocado', description: 'Weekly cold-chain movement to Rotterdam, 15 MT average load.', locationLabel: 'Origin: Tanzania', daysLabel: 'Archived example' },
  { id: 'r3', buyerBusinessId: 'b14', buyerName: 'Jeddah Meridian Foods', role: 'buyer', status: 'archived', qty: 25, order: 3, title: 'Raw cashew kernel W240, 25 MT CIF Jeddah', description: 'Buyer requests lab test, broken ratio details, and sample timeline before final quote.', locationLabel: 'Benin → Saudi Arabia', origin: 'Benin', destination: 'Saudi Arabia', targetPrice: 980, currency: 'USD', incoterm: 'CIF', quotes: [], daysLabel: 'Archived example' },
  { id: 'r4', buyerBusinessId: 'b21', buyerName: 'Mombasa Milling Partners', role: 'buyer', status: 'archived', qty: 60, order: 4, title: 'Yellow maize feed grade, 60 MT, CFR Mombasa', description: 'Immediate supplier confirmation required with SGS report and packing details.', locationLabel: 'Tanzania → Kenya', origin: 'Tanzania', destination: 'Kenya', targetPrice: 560, currency: 'USD', incoterm: 'CFR', quotes: [], daysLabel: 'Archived example' },
];

const feedPosts = [
  {
    id: 'f-art-1',
    type: 'article',
    name: 'Borderless Trade Desk',
    authorRole: 'Market Intelligence',
    verified: true,
    title: 'Nigeria to UAE White Sesame: Packing, Lab Specs, and Port Clearance Checklist',
    category: 'Corridor guide',
    corridor: 'Nigeria → UAE',
    readTime: '4 min read',
    excerpt: 'A practical exporter and importer checklist covering 99.5% purity cleaning, moisture limits under 6%, pre-shipment inspection, and Tin Can to Jebel Ali dispatch.',
    content: 'Moving containerised white sesame from Northern Nigeria to Jebel Ali reliably comes down to three verifiable checkpoints before a vessel sails.\n\n1. Specification alignment before contract\nConfirm purity (99.5% machine cleaned or 99.9% sortex), maximum moisture (6.0%), free fatty acids (max 1.5%), and oil content (≥ 50%) in the buyer request. Packaging should specify 50 kg PP export bags with clean lot markings so the inspection report maps directly to the Bill of Lading.\n\n2. Independent pre-shipment inspection\nAlways schedule sampling and moisture/aflatoxin testing with an independent partner lab prior to container sealing. On Borderless, a failed lab check automatically pauses dispatch and returns the trade to exporter matching so neither side ships out-of-spec cargo.\n\n3. Port clearance and payment handover\nAttach the phytosanitary certificate, Certificate of Analysis (CoA), and Clean On-Board Bill of Lading directly to the shared trade record. Settle via Letter of Credit or Cash Against Documents through a licensed financial partner—never through informal escrow.',
    image: '/assets/trade-meeting.jpg',
    createdAt: Date.now() - 420000,
    comments: [
      { id: 'c1', authorName: 'Northstar Exporters', authorRole: 'Verified exporter', text: 'Pre-clearing the phytosanitary cert 48 hours ahead cut our Lagos turnaround by two days.', createdAt: Date.now() - 180000 },
    ],
    stats: { likes: 34, comments: 1, shares: 11, saves: 19, bookmarks: 9 },
  },
  {
    id: 'f-svc-1',
    type: 'service',
    name: 'GulfLine Freight & Forwarding',
    authorRole: 'Logistics partner',
    verified: true,
    serviceName: 'Lagos to Jebel Ali Dry & Reefer Container Forwarding',
    serviceCategory: 'Logistics & freight',
    corridor: 'Nigeria → UAE',
    serviceRegions: 'Nigeria, UAE, Kenya, Tanzania, Netherlands',
    serviceFee: 'From $95 / MT · 3% partner commission',
    contactPhone: '+971501234567',
    contactEmail: 'ops@gulfline-freight.example',
    content: 'Weekly export container slots from Apapa and Tin Can Island directly into Jebel Ali. Includes inland haulage coordination from Kano/Kaduna warehouses, customs export filing, and live milestone updates logged on your Borderless trade tracker.',
    image: '/assets/hero-trade.jpg',
    createdAt: Date.now() - 960000,
    comments: [],
    stats: { likes: 21, comments: 0, shares: 6, saves: 14, bookmarks: 6 },
  },
  {
    id: 'f-art-2',
    type: 'article',
    name: 'Amina Bello · Meridian Advisory',
    authorRole: 'Quality & compliance',
    verified: true,
    title: 'Why Independent Pre-Shipment Inspection Protects First-Time Buyers and Exporters',
    category: 'Quality standards',
    corridor: 'Pan-Africa → Global',
    readTime: '3 min read',
    excerpt: 'How a single third-party Certificate of Analysis reduces disputes, unlocks faster trade finance referrals, and speeds up repeat orders.',
    content: 'For first-time trading pairs across Africa, the Gulf, and Europe, price rarely kills the deal—uncertainty over delivered quality does.\n\nWhen both sides agree to an independent inspection gate before loading, the exporter gains objective proof that cargo left the warehouse on spec, and the buyer avoids costly port demurrage or rejection claims on arrival.\n\nLicensed banks and payment partners also rely on clean inspection reports and CoAs when releasing Letter of Credit or CAD payments. Recording every lab document inside the shared trade workspace turns one successful shipment into a reusable trust record for the next contract.',
    image: '/assets/exporter-woman.jpg',
    createdAt: Date.now() - 1800000,
    comments: [],
    stats: { likes: 29, comments: 0, shares: 8, saves: 16, bookmarks: 7 },
  },
  {
    id: 'f-svc-2',
    type: 'service',
    name: 'Meridian Agri Inspection Labs',
    authorRole: 'Inspection partner',
    verified: true,
    serviceName: '48-Hour Pre-Shipment Sampling, Moisture & Aflatoxin Testing',
    serviceCategory: 'Quality & inspection',
    corridor: 'West & East Africa',
    serviceRegions: 'Nigeria, Ghana, Kenya, Tanzania, Benin',
    serviceFee: 'USD 150 flat referral fee per lot',
    contactPhone: '+2348031234567',
    contactEmail: 'booking@meridian-labs.example',
    content: 'Accredited field inspectors and lab testing for sesame, cocoa, cashew, maize, and fresh produce. Receive signed Certificates of Analysis, moisture profiles, purity breakdowns, and container seal photo logs within 48 hours of sampling.',
    image: '/assets/farmers-coop.jpg',
    createdAt: Date.now() - 2300000,
    comments: [],
    stats: { likes: 19, comments: 0, shares: 5, saves: 12, bookmarks: 5 },
  },
  {
    id: 'f1',
    type: 'product',
    name: 'Danson Tanzania Limited',
    authorRole: 'Verified exporter',
    verified: true,
    content: 'Uploaded new Grade A Hass avocado lots with full cold-chain readiness. Export slot available for next week’s dispatch to Rotterdam.',
    image: commodityImages.avocado,
    productName: 'Hass Avocado',
    productOrigin: 'Tanzania',
    productPrice: 'Grade A · $1,250/MT',
    corridor: 'Tanzania → EU',
    createdAt: Date.now() - 2800000,
    comments: [],
    stats: { likes: 18, comments: 0, shares: 2, saves: 7, bookmarks: 3 },
  },
  {
    id: 'f-svc-3',
    type: 'service',
    name: 'CorridorPay Licensed Settlement',
    authorRole: 'Payments & finance partner',
    verified: true,
    serviceName: 'Letter of Credit (LC), CAD & Cross-Border FX Settlement',
    serviceCategory: 'Payments & finance',
    corridor: 'Africa → UAE / EU',
    serviceRegions: 'Nigeria, UAE, Kenya, Saudi Arabia, Netherlands',
    serviceFee: '0.5% origination referral fee',
    contactPhone: '+971509876543',
    contactEmail: 'trade@corridorpay.example',
    content: 'Fast documentary credit handling, FX hedging across USD/EUR/AED/NGN, and invoice finance referrals for verified exporters and importers. Regulated settlement directly through licensed banking rails—zero client funds held on Borderless.',
    image: '/assets/market.jpg',
    createdAt: Date.now() - 3200000,
    comments: [],
    stats: { likes: 24, comments: 0, shares: 7, saves: 15, bookmarks: 8 },
  },
  {
    id: 'f2',
    type: 'rfq',
    name: 'FreshHarvest Buyer Group',
    authorRole: 'Buyer',
    verified: false,
    content: 'Seeking 60 MT yellow maize with SGS inspection report and CFR Mombasa terms. Prefer ready-to-load lots within 10 days.',
    image: commodityImages.maize,
    rfqCommodity: 'Yellow Maize',
    rfqQuantity: '60 MT',
    rfqDeadline: '10 days',
    corridor: 'Rift Valley → Mombasa',
    createdAt: Date.now() - 3800000,
    comments: [],
    stats: { likes: 12, comments: 0, shares: 3, saves: 4, bookmarks: 1 },
  },
  {
    id: 'f3',
    type: 'update',
    name: 'Northstar Exporters',
    authorRole: 'Verified exporter',
    verified: true,
    corridor: 'Nigeria → UAE',
    content: 'Cleaned white sesame stock replenished in our Kano warehouse. Ready to lock FOB Lagos pricing for verified buyers confirming before Friday.',
    image: commodityImages.sesame,
    createdAt: Date.now() - 4500000,
    comments: [],
    stats: { likes: 14, comments: 0, shares: 1, saves: 4, bookmarks: 2 },
  },
  {
    id: 'f6',
    type: 'product',
    name: 'Abidjan Cacao Cooperative',
    authorRole: 'Verified exporter',
    verified: true,
    content: 'Traceable fermented cocoa beans from this season are ready for long-term offtake and specialty roasting programs.',
    image: commodityImages.cocoa,
    productName: 'Fermented Cocoa',
    productOrigin: 'Côte d’Ivoire',
    productPrice: 'Main crop · $1,450/MT',
    corridor: 'West Africa → EU',
    createdAt: Date.now() - 6200000,
    comments: [],
    stats: { likes: 22, comments: 0, shares: 5, saves: 9, bookmarks: 4 },
  },
  {
    id: 'f7',
    type: 'update',
    name: 'Kaduna Sesame Cooperative',
    authorRole: 'Grower cooperative',
    verified: true,
    corridor: 'Nigeria → UAE',
    content: 'Post-harvest cleaning and bagging underway for 120 MT of creamy white sesame. Pre-shipment samples available for verified buyers this week.',
    image: '/assets/farmers-harvest.jpg',
    createdAt: Date.now() - 7600000,
    comments: [],
    stats: { likes: 17, comments: 0, shares: 3, saves: 6, bookmarks: 2 },
  },
  {
    id: 'f11',
    type: 'product',
    name: 'Dakar Cashew Works',
    authorRole: 'Verified exporter',
    verified: true,
    content: 'W240 cashew kernels, vacuum packed and ready for independent inspection scheduling before shipment.',
    image: commodityImages.cashew,
    productName: 'Cashew Kernel W240',
    productOrigin: 'Senegal',
    productPrice: 'W240 · $980/MT',
    corridor: 'West Africa → Global',
    createdAt: Date.now() - 13700000,
    comments: [],
    stats: { likes: 18, comments: 0, shares: 4, saves: 8, bookmarks: 2 },
  },
];

const businesses = [
  {
    id: 'b1', name: 'Danson Tanzania Limited', role: 'supplier', country: 'Tanzania',
    markets: ['Netherlands', 'Kenya', 'UAE'], categories: ['Avocado', 'Fresh produce'],
    verificationStatus: 'verified', yearEstablished: '2014', certifications: ['Global GAP', 'Phytosanitary ready'],
    description: 'Export-focused grower and packhouse supplying consistent Grade A Hass avocado.',
    productsListed: 8, rfqsCreated: 2, opportunities: 6,
  },
  {
    id: 'b2', name: 'FreshHarvest Buyer Group', role: 'buyer', country: 'United Arab Emirates',
    markets: ['UAE', 'Saudi Arabia', 'Kenya'], categories: ['Grains', 'Oilseeds'],
    verificationStatus: 'pending', yearEstablished: '2019', certifications: ['Importer licence'],
    description: 'Regional food importer sourcing reliable agricultural supply for distribution partners.',
    productsListed: 0, rfqsCreated: 7, opportunities: 3,
  },
  {
    id: 'b3', name: 'Northstar Exporters', role: 'supplier', country: 'Nigeria',
    markets: ['UAE', 'India', 'Turkey'], categories: ['Sesame', 'Cashew'],
    verificationStatus: 'verified', yearEstablished: '2011', certifications: ['SON certified'],
    description: 'Specialist exporter of cleaned sesame and responsibly sourced cashew from West Africa.',
    productsListed: 12, rfqsCreated: 1, opportunities: 9,
  },
  { id: 'b4', name: 'Kigali Fresh Routes', role: 'supplier', country: 'Rwanda', markets: ['Kenya', 'Uganda', 'UAE'], categories: ['Coffee', 'Horticulture'], verificationStatus: 'verified', yearEstablished: '2016', certifications: ['Rwanda FDA'], description: 'Specialist exporter connecting East African growers with buyers seeking consistent supply.', productsListed: 7, rfqsCreated: 2, opportunities: 4 },
  { id: 'b5', name: 'Abidjan Cacao Cooperative', role: 'supplier', country: 'Cote d’Ivoire', markets: ['France', 'Netherlands', 'Ghana'], categories: ['Cocoa', 'Cocoa products'], verificationStatus: 'verified', yearEstablished: '2008', certifications: ['Rainforest Alliance'], description: 'Cooperative network supplying traceable fermented cocoa beans.', productsListed: 9, rfqsCreated: 3, opportunities: 5 },
  { id: 'b6', name: 'Lagos Agro Commodities', role: 'supplier', country: 'Nigeria', markets: ['Egypt', 'India', 'UAE'], categories: ['Ginger', 'Hibiscus', 'Sesame'], verificationStatus: 'pending', yearEstablished: '2020', certifications: ['Export permit submitted'], description: 'Agri-commodity exporter with consolidated supply from Northern Nigeria.', productsListed: 5, rfqsCreated: 1, opportunities: 2 },
  { id: 'b7', name: 'Maputo Grain House', role: 'supplier', country: 'Mozambique', markets: ['Malawi', 'Zimbabwe', 'Tanzania'], categories: ['Maize', 'Pulses'], verificationStatus: 'verified', yearEstablished: '2013', certifications: ['SENASA equivalent'], description: 'Regional grain supplier serving Southern African food and feed buyers.', productsListed: 6, rfqsCreated: 2, opportunities: 4 },
  { id: 'b8', name: 'Nairobi Tea & Produce', role: 'supplier', country: 'Kenya', markets: ['Egypt', 'United Kingdom', 'UAE'], categories: ['Tea', 'Avocado', 'Macadamia'], verificationStatus: 'verified', yearEstablished: '2010', certifications: ['Global GAP'], description: 'Kenyan producer and exporter with farm-level traceability.', productsListed: 11, rfqsCreated: 1, opportunities: 7 },
  { id: 'b9', name: 'Accra Harvest Link', role: 'supplier', country: 'Ghana', markets: ['Nigeria', 'Togo', 'Netherlands'], categories: ['Pineapple', 'Cocoa', 'Plantain'], verificationStatus: 'pending', yearEstablished: '2021', certifications: ['Documents under review'], description: 'Fresh produce aggregator sourcing from smallholder farms in Ghana.', productsListed: 4, rfqsCreated: 1, opportunities: 2 },
  { id: 'b10', name: 'Addis Pulse Exporters', role: 'supplier', country: 'Ethiopia', markets: ['Saudi Arabia', 'UAE', 'Italy'], categories: ['Coffee', 'Sesame', 'Pulses'], verificationStatus: 'verified', yearEstablished: '2007', certifications: ['ECX registered'], description: 'Export partner for specialty coffee and Ethiopian pulses.', productsListed: 10, rfqsCreated: 2, opportunities: 6 },
  { id: 'b11', name: 'Dakar Cashew Works', role: 'supplier', country: 'Senegal', markets: ['India', 'Vietnam', 'Turkey'], categories: ['Cashew', 'Peanuts'], verificationStatus: 'verified', yearEstablished: '2015', certifications: ['HACCP'], description: 'West African processor and exporter of graded nuts and kernels.', productsListed: 8, rfqsCreated: 2, opportunities: 4 },
  { id: 'b12', name: 'Lusaka Farm Gate', role: 'supplier', country: 'Zambia', markets: ['DRC', 'Tanzania', 'South Africa'], categories: ['Soybean', 'Maize', 'Wheat'], verificationStatus: 'pending', yearEstablished: '2018', certifications: ['Registration submitted'], description: 'Commercial farm network supplying staple crops across Southern Africa.', productsListed: 5, rfqsCreated: 1, opportunities: 2 },
  { id: 'b13', name: 'Dubai FoodLink Imports', role: 'buyer', country: 'United Arab Emirates', markets: ['East Africa', 'West Africa', 'India'], categories: ['Fresh produce', 'Grains'], verificationStatus: 'verified', yearEstablished: '2012', certifications: ['Importer licence', 'ISO 22000'], description: 'Food distribution group sourcing dependable agricultural supply for the Gulf.', productsListed: 0, rfqsCreated: 8, opportunities: 6 },
  { id: 'b14', name: 'Jeddah Meridian Foods', role: 'buyer', country: 'Saudi Arabia', markets: ['Sudan', 'Ethiopia', 'Nigeria'], categories: ['Sesame', 'Pulses', 'Nuts'], verificationStatus: 'verified', yearEstablished: '2006', certifications: ['SFDA registered'], description: 'Saudi food manufacturer and importer seeking reliable commodity partners.', productsListed: 0, rfqsCreated: 6, opportunities: 5 },
  { id: 'b15', name: 'Rotterdam Fresh Exchange', role: 'buyer', country: 'Netherlands', markets: ['Kenya', 'Tanzania', 'Ghana'], categories: ['Avocado', 'Pineapple', 'Mango'], verificationStatus: 'verified', yearEstablished: '2015', certifications: ['BRCGS'], description: 'European produce buyer coordinating weekly supply into Rotterdam.', productsListed: 0, rfqsCreated: 7, opportunities: 8 },
  { id: 'b16', name: 'Cairo Grain Procurement', role: 'buyer', country: 'Egypt', markets: ['Sudan', 'Ethiopia', 'Kenya'], categories: ['Maize', 'Wheat', 'Sesame'], verificationStatus: 'pending', yearEstablished: '2017', certifications: ['Importer review'], description: 'Industrial food buyer seeking predictable grain and oilseed supply.', productsListed: 0, rfqsCreated: 5, opportunities: 3 },
  { id: 'b17', name: 'Mumbai Origin Foods', role: 'buyer', country: 'India', markets: ['Nigeria', 'Senegal', 'Tanzania'], categories: ['Cashew', 'Sesame', 'Cocoa'], verificationStatus: 'verified', yearEstablished: '2009', certifications: ['FSSAI registered'], description: 'Ingredient buyer sourcing African commodities for food manufacturing.', productsListed: 0, rfqsCreated: 9, opportunities: 7 },
  { id: 'b18', name: 'Nairobi Retail Supply Co', role: 'buyer', country: 'Kenya', markets: ['Uganda', 'Tanzania', 'Zambia'], categories: ['Rice', 'Pulses', 'Fresh produce'], verificationStatus: 'verified', yearEstablished: '2018', certifications: ['KEBS registered'], description: 'Retail and hospitality supplier buying across East African corridors.', productsListed: 0, rfqsCreated: 4, opportunities: 3 },
  { id: 'b19', name: 'Lome Food Processors', role: 'buyer', country: 'Togo', markets: ['Ghana', 'Benin', 'Nigeria'], categories: ['Maize', 'Cassava', 'Soybean'], verificationStatus: 'pending', yearEstablished: '2022', certifications: ['Documents under review'], description: 'Regional processor looking for dependable raw agricultural inputs.', productsListed: 0, rfqsCreated: 3, opportunities: 2 },
  { id: 'b20', name: 'Paris Cacao & Coffee House', role: 'buyer', country: 'France', markets: ['Cote d’Ivoire', 'Ghana', 'Ethiopia'], categories: ['Cocoa', 'Coffee'], verificationStatus: 'verified', yearEstablished: '2005', certifications: ['Rainforest Alliance buyer'], description: 'Specialty ingredient buyer with long-term African sourcing programs.', productsListed: 0, rfqsCreated: 6, opportunities: 5 },
  { id: 'b21', name: 'Mombasa Milling Partners', role: 'buyer', country: 'Kenya', markets: ['Tanzania', 'Uganda', 'Zambia'], categories: ['Maize', 'Wheat', 'Rice'], verificationStatus: 'verified', yearEstablished: '2014', certifications: ['KEBS registered'], description: 'Millers and food manufacturers sourcing staple grains for East African markets.', productsListed: 0, rfqsCreated: 5, opportunities: 4 },
  { id: 'b22', name: 'Kaduna Sesame Cooperative', role: 'supplier', country: 'Nigeria', markets: ['UAE', 'India'], categories: ['Sesame'], verificationStatus: 'verified', yearEstablished: '2017', certifications: ['NEPC registered'], description: 'Northern Nigerian sesame grower group with consolidated export lots.', productsListed: 3, rfqsCreated: 0, opportunities: 0 },
  { id: 'b23', name: 'Kano Grain Exporters', role: 'supplier', country: 'Nigeria', markets: ['UAE', 'Turkey'], categories: ['Sesame', 'Grains'], verificationStatus: 'verified', yearEstablished: '2015', certifications: ['Export licence on file'], description: 'Nigerian exporter of cleaned sesame and other grains with export documentation.', productsListed: 4, rfqsCreated: 0, opportunities: 0 },
];

const opportunities = [];

const verificationQueue = [
  { id: 'v1', businessId: 'b2', requestedAt: 'Today, 08:14', reason: 'New buyer profile submitted for review' },
];
const researchRequests = [];
const researchIntroductions = [];
const users = [];

const tradeStages = [
  'request_verified', 'suppliers_matched', 'quotes_received', 'quote_accepted',
  'quality_passed', 'shipment_booked', 'in_transit', 'delivered'
];
const tradeRequests = [];
const tradeQuotes = [];
const trades = [];
const defaultPartners = [
  {
    id: 'pt-freight-1',
    name: 'GulfLine Freight & Forwarding',
    serviceTypes: ['logistics'],
    countriesCovered: ['Nigeria', 'UAE', 'Kenya', 'Tanzania', 'Netherlands'],
    agreementTerms: 'Preferred corridor rates on Lagos (Apapa/Tin Can) to Jebel Ali containers',
    feeBasis: '3% commission per shipment',
    contactEmail: 'ops@gulfline-freight.example',
    contactPhone: '+971501234567',
    active: true,
    createdAt: new Date('2026-11-15T09:00:00Z').toISOString(),
  },
  {
    id: 'pt-lab-1',
    name: 'Meridian Agri Inspection Labs',
    serviceTypes: ['quality'],
    countriesCovered: ['Nigeria', 'Ghana', 'Kenya', 'Tanzania', 'Benin'],
    agreementTerms: 'Pre-shipment sampling, moisture, purity, FFA, and aflatoxin testing within 48 hours',
    feeBasis: 'USD 150 referral fee per lot',
    contactEmail: 'booking@meridian-labs.example',
    contactPhone: '+2348031234567',
    active: true,
    createdAt: new Date('2026-11-18T10:30:00Z').toISOString(),
  },
  {
    id: 'pt-pay-1',
    name: 'CorridorPay Licensed Settlement',
    serviceTypes: ['payment'],
    countriesCovered: ['Nigeria', 'UAE', 'Kenya', 'Saudi Arabia', 'Netherlands'],
    agreementTerms: 'Licensed LC, CAD, and trade FX settlement partner. Borderless never holds funds.',
    feeBasis: '0.5% origination referral fee',
    contactEmail: 'trade@corridorpay.example',
    contactPhone: '+971509876543',
    active: true,
    createdAt: new Date('2026-11-20T12:00:00Z').toISOString(),
  },
];

const defaultProductCatalog = [
  {
    id: 'cat-sesame',
    name: 'White Sesame Seed',
    hsCode: '1207.40',
    category: 'Oilseeds',
    grades: ['99.5% machine cleaned', '99.9% sortex', 'Natural FAQ'],
    standardSpecs: { purity: '≥ 99.5%', moisture: 'Max 6.0%', ffa: 'Max 1.5%', colour: 'Natural creamy white', oilContent: '≥ 50%' },
    defaultPackaging: '50 kg PP bags',
  },
  {
    id: 'cat-cocoa',
    name: 'Fermented Cocoa Beans',
    hsCode: '1801.00',
    category: 'Cocoa & coffee',
    grades: ['Grade I Main Crop', 'Grade II', 'Organic certified'],
    standardSpecs: { moisture: 'Max 7.5%', beanCount: 'Max 100 / 100g', slatey: 'Max 3%', mouldy: 'Max 3%' },
    defaultPackaging: '64 kg jute bags',
  },
  {
    id: 'cat-cashew',
    name: 'Raw Cashew Nuts',
    hsCode: '0801.31',
    category: 'Nuts',
    grades: ['48–52 lbs KOR', '46–48 lbs KOR', 'W240 kernel'],
    standardSpecs: { outturn: '48–52 lbs/80kg bag', nutCount: '180–200 nuts/kg', moisture: 'Max 8.5%', defective: '< 8%' },
    defaultPackaging: '80 kg jute bags',
  },
  {
    id: 'cat-avocado',
    name: 'Hass Avocado',
    hsCode: '0804.40',
    category: 'Fresh produce',
    grades: ['Grade A Class I', 'Grade B processing'],
    standardSpecs: { dryMatter: '≥ 23.0%', oilContent: '≥ 11.2%', coldChain: '+5.0°C to +5.5°C', blemish: 'Max 2%' },
    defaultPackaging: '4 kg or 10 kg vented cartons',
  },
  {
    id: 'cat-maize',
    name: 'Yellow Maize',
    hsCode: '1005.90',
    category: 'Grains',
    grades: ['Food grade', 'Feed grade'],
    standardSpecs: { moisture: 'Max 13.5%', foreignMatter: 'Max 1.0%', brokenKernels: 'Max 2.0%', aflatoxin: '< 10 ppb' },
    defaultPackaging: '50 kg PP bags or bulk',
  },
  {
    id: 'cat-coffee',
    name: 'Green Arabica Coffee',
    hsCode: '0901.11',
    category: 'Cocoa & coffee',
    grades: ['Specialty AA', 'Washed AB', 'Natural Grade 2'],
    standardSpecs: { moisture: '10.5%–12.0%', screenSize: '16–18', defectCount: 'Max 5 / 300g', cupScore: '82+' },
    defaultPackaging: '60 kg jute bags with GrainPro',
  },
];

const configMeta = {
  corridors: [
    { id: 'ng-ae', origin: 'Nigeria', destination: 'UAE', port: 'Jebel Ali', status: 'Active pilot' },
    { id: 'tz-nl', origin: 'Tanzania', destination: 'Netherlands', port: 'Rotterdam', status: 'Active' },
    { id: 'bj-sa', origin: 'Benin', destination: 'Saudi Arabia', port: 'Jeddah', status: 'Active' },
    { id: 'ke-ae', origin: 'Kenya', destination: 'UAE', port: 'Jebel Ali', status: 'Planned' },
    { id: 'gh-ng', origin: 'Ghana', destination: 'Nigeria', port: 'Apapa / Lagos', status: 'AfCFTA roadmap' },
    { id: 'ci-fr', origin: 'Cote d’Ivoire', destination: 'France', port: 'Marseille', status: 'Active' },
  ],
  incoterms: ['FOB', 'CFR', 'CIF', 'FCA', 'EXW'],
  currencies: ['USD', 'EUR', 'AED', 'NGN', 'CNY'],
  serviceTypes: [
    { id: 'logistics', name: 'Logistics & fulfilment', description: 'Haulage to port, ocean freight, and customs clearance via partner forwarders.' },
    { id: 'quality', name: 'Inspection & lab testing', description: 'Pre-shipment inspection, moisture, purity, and lab reports via partner labs.' },
    { id: 'payment', name: 'Payments & finance referral', description: 'LC, CAD, FX, and trade finance through licensed partners. Zero funds held by Borderless.' },
    { id: 'intelligence', name: 'Market snapshot', description: 'Public-data price benchmark and corridor summary added by Borderless ops.' },
  ],
  documentTypes: [
    { id: 'cac_certificate', label: 'Company registration (CAC)' },
    { id: 'export_licence', label: 'Export licence / NEPC' },
    { id: 'references', label: 'Business references' },
    { id: 'warehouse_photo', label: 'Warehouse / site photo' },
    { id: 'contract', label: 'Signed contract' },
    { id: 'phytosanitary', label: 'Phytosanitary certificate' },
    { id: 'certificate_of_analysis', label: 'Certificate of analysis (CoA)' },
    { id: 'inspection_report', label: 'Inspection report' },
    { id: 'bill_of_lading', label: 'Bill of lading (B/L)' },
    { id: 'payment_confirmation', label: 'Payment confirmation' },
    { id: 'other', label: 'Other document' },
  ],
};

const partners = defaultPartners.map((item) => ({ ...item }));
const productCatalog = defaultProductCatalog.map((item) => ({ ...item, grades: [...item.grades], standardSpecs: { ...item.standardSpecs } }));
const documents = [];
const serviceRequests = [];
const tradeEvents = [];

function ensureRecordDefaults() {
  businesses.forEach((business) => {
    if (typeof business.phone !== 'string') business.phone = '';
    if (typeof business.email !== 'string') business.email = '';
    if (typeof business.isFounderOwned !== 'boolean') business.isFounderOwned = false;
    if (!business.verificationChecklist) {
      const passed = business.verificationStatus === 'verified';
      business.verificationChecklist = {
        cacRegistration: passed,
        exportRegistration: passed,
        warehouseVisit: passed,
        references: passed,
        documentsSeen: passed,
      };
    }
  });
  rfqs.forEach((rfq, index) => {
    if (!rfq.createdAt) rfq.createdAt = new Date(Date.now() - (index + 3) * 86400000).toISOString();
    if (!Array.isArray(rfq.qaMessages)) rfq.qaMessages = [];
  });
  opportunities.forEach((opportunity) => {
    if (!opportunity.acceptedAt) opportunity.acceptedAt = opportunity.events?.[0]?.at || new Date().toISOString();
    if (typeof opportunity.tradeFee !== 'number' || !Number.isFinite(opportunity.tradeFee)) opportunity.tradeFee = 0;
  });
}

function parseFeeNumber(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const cleaned = String(raw || '').replace(/,/g, '');
  const match = cleaned.match(/\d+(?:\.\d+)?/);
  return match ? Math.max(0, Number(match[0])) : 0;
}

function sanitizePhoneDigits(raw) {
  return String(raw || '').replace(/[^\d]/g, '');
}

function buildSafeWhatsAppUrl(phone, text) {
  const digits = sanitizePhoneDigits(phone);
  const encodedText = encodeURIComponent(String(text || '').slice(0, 600));
  return digits ? `https://wa.me/${digits}?text=${encodedText}` : `https://wa.me/?text=${encodedText}`;
}

function buildSafeMailtoUrl(email, subject, body) {
  const safeEmail = String(email || '').trim();
  const safeTarget = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail) ? safeEmail : '';
  return `mailto:${safeTarget}?subject=${encodeURIComponent(String(subject || '').slice(0, 160))}&body=${encodeURIComponent(String(body || '').slice(0, 800))}`;
}

function isValidTodayOrFutureDate(dateStr) {
  const str = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const parsed = new Date(`${str}T23:59:59Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const todayStr = new Date().toISOString().slice(0, 10);
  return str >= todayStr;
}

function normalizeOpportunityStatus(status) {
  return ({ matched: 'quote_accepted', rfq: 'quote_accepted', qualified: 'contracting', shipped: 'in_transit', sourcing: 'matching', closed: 'cancelled' })[status] || status;
}

function appendTradeEvent(trade, type, actor, detail, data = {}) {
  const event = {
    id: `e${crypto.randomUUID()}`,
    tradeId: trade.id,
    type,
    actor,
    detail,
    data,
    createdAt: new Date().toISOString(),
  };
  tradeEvents.push(event);
  if (Array.isArray(trade.timeline)) trade.timeline.push(event);
  if (Array.isArray(trade.events)) trade.events.push({ type, actor, note: detail, at: event.createdAt });
  persistData();
  return event;
}

function persistData() {
  fs.mkdirSync(DATA_DIRECTORY, { recursive: true });
  const temporaryFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify({
    users,
    businesses,
    verificationQueue,
    researchRequests,
    researchIntroductions,
    rfqs,
    opportunities,
    tradeRequests,
    tradeQuotes,
    trades,
    partners,
    productCatalog,
    documents,
    feedPosts,
    serviceRequests,
    tradeEvents,
  }, null, 2));
  fs.renameSync(temporaryFile, DATA_FILE);
}

function loadPersistentData() {
  if (!fs.existsSync(DATA_FILE)) {
    ensureRecordDefaults();
    return;
  }
  const stored = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (Array.isArray(stored.users)) users.push(...stored.users);
  if (Array.isArray(stored.businesses)) {
    const seedBusinesses = new Map(businesses.map((business) => [business.id, business]));
    const savedBusinesses = stored.businesses.map((business) => ({ ...(seedBusinesses.get(business.id) || {}), ...business }));
    businesses.splice(0, businesses.length, ...savedBusinesses);
  }
  if (Array.isArray(stored.verificationQueue)) verificationQueue.splice(0, verificationQueue.length, ...stored.verificationQueue);
  if (Array.isArray(stored.researchRequests)) researchRequests.push(...stored.researchRequests);
  if (Array.isArray(stored.researchIntroductions)) researchIntroductions.push(...stored.researchIntroductions);
  if (Array.isArray(stored.rfqs)) {
    const seedRfqs = new Map(rfqs.map((rfq) => [rfq.id, rfq]));
    const savedRfqs = stored.rfqs.map((rfq) => {
      const seed = seedRfqs.get(rfq.id);
      const merged = { ...(seed || {}), ...rfq };
      if (merged.origin && merged.destination) merged.locationLabel = `${merged.origin} → ${merged.destination}`;
      if (seed && ['open', 'urgent'].includes(merged.status)) {
        merged.status = seed.status;
        merged.assignedSuppliers = seed.assignedSuppliers;
      } else if (!seed && merged.status === 'open') {
        merged.status = 'under_review';
      }
      return merged;
    });
    rfqs.splice(0, rfqs.length, ...savedRfqs);
  }
  if (Array.isArray(stored.opportunities)) {
    const savedOpportunities = stored.opportunities.filter((opportunity) => !['o1', 'o2', 'o3'].includes(opportunity.id)).map((opportunity) => ({
      ...opportunity,
      status: normalizeOpportunityStatus(opportunity.status),
    }));
    opportunities.splice(0, opportunities.length, ...savedOpportunities);
  }
  if (Array.isArray(stored.tradeRequests)) tradeRequests.push(...stored.tradeRequests);
  if (Array.isArray(stored.tradeQuotes)) tradeQuotes.push(...stored.tradeQuotes);
  if (Array.isArray(stored.trades)) trades.push(...stored.trades);
  if (Array.isArray(stored.partners) && stored.partners.length > 0) {
    partners.splice(0, partners.length, ...stored.partners);
  }
  if (Array.isArray(stored.productCatalog) && stored.productCatalog.length > 0) {
    productCatalog.splice(0, productCatalog.length, ...stored.productCatalog);
  }
  if (Array.isArray(stored.documents)) documents.push(...stored.documents);
  if (Array.isArray(stored.feedPosts) && stored.feedPosts.length > 0) {
    feedPosts.splice(0, feedPosts.length, ...stored.feedPosts.map((post) => ({
      ...post,
      comments: Array.isArray(post.comments) ? post.comments : [],
    })));
  }
  if (Array.isArray(stored.serviceRequests)) serviceRequests.push(...stored.serviceRequests);
  if (Array.isArray(stored.tradeEvents)) tradeEvents.push(...stored.tradeEvents);
  ensureRecordDefaults();
}

function createPasswordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}

function findUserFromRequest(req) {
  const cookie = String(req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  const sessionId = cookie?.slice(SESSION_COOKIE.length + 1);
  if (!sessionId) return null;
  const session = sessions.get(sessionId);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return users.find((user) => user.id === session.userId) || null;
}

function requireUser(req, res) {
  const user = findUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in to access your account and research requests.' });
    return null;
  }
  return user;
}

const otpChallenges = new Map();

function normalizeIdentifier(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { kind: 'email', key: `email:${value.toLowerCase()}`, value: value.toLowerCase(), masked: value.replace(/(^.).*(@.*$)/, '$1***$2') };
  }
  const digits = value.replace(/\D+/g, '');
  if (digits.length >= 7 && digits.length <= 15) {
    return { kind: 'phone', key: `phone:+${digits}`, value: `+${digits}`, masked: `+***${digits.slice(-4)}` };
  }
  return null;
}

function hashOtpCode(identifierKey, code) {
  return crypto.createHash('sha256').update(`${identifierKey}:${String(code).trim()}`).digest('hex');
}

function publicUser(user) {
  if (!user) return null;
  const company = user.companyId ? businesses.find((b) => b.id === user.companyId) || null : null;
  return {
    id: user.id,
    name: user.name,
    email: user.email || '',
    phone: user.phone || '',
    role: ['buyer', 'supplier', 'ops'].includes(user.role) ? user.role : 'buyer',
    companyId: user.companyId || '',
    company: company ? { id: company.id, name: company.name, role: company.role, country: company.country, verificationStatus: company.verificationStatus } : null,
  };
}

function verifyMutationOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return Boolean(expectedHost) && parsed.host === expectedHost;
  } catch {
    return false;
  }
}

function requireLocalAdmin(req, res) {
  const user = findUserFromRequest(req);
  if (user && user.role === 'ops') {
    if (!verifyMutationOrigin(req) && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      res.status(403).json({ error: 'Cross-origin mutation blocked.' });
      return false;
    }
    return true;
  }
  // Allow direct unproxied loopback requests during local development/tests only.
  const remoteAddress = String(req.socket.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
  const isDirectLoopback = (remoteAddress === '127.0.0.1' || remoteAddress === '::1') && !req.headers['x-forwarded-for'];
  if (isDirectLoopback && process.env.NODE_ENV !== 'production') return true;
  res.status(403).json({ error: 'Borderless Ops sign-in is required for operations actions.' });
  return false;
}

function startUserSession(res, user, req) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, { userId: user.id, expiresAt: Date.now() + SESSION_MAX_AGE });
  const isHttps = Boolean(req?.secure || String(req?.headers?.['x-forwarded-proto'] || '').includes('https') || process.env.NODE_ENV === 'production');
  const cookieAttrs = isHttps
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${sessionId}; ${cookieAttrs}; Max-Age=${SESSION_MAX_AGE / 1000}`);
}

function clearUserSession(req, res) {
  const cookie = String(req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (cookie) sessions.delete(cookie.slice(SESSION_COOKIE.length + 1));
  const isHttps = Boolean(req?.secure || String(req?.headers?.['x-forwarded-proto'] || '').includes('https') || process.env.NODE_ENV === 'production');
  const cookieAttrs = isHttps
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttrs}; Max-Age=0`);
}

const simulationScenarios = [
  { id: 'avocado', name: 'The Rotterdam avocado route', product: 'Hass Avocado', quantity: '15 MT', origin: 'Tanzania', destination: 'Netherlands', buyer: 'Rotterdam Fresh Exchange', exporter: 'Danson Tanzania Limited', description: 'A European buyer needs a dependable weekly avocado program from East Africa.' },
  { id: 'sesame', name: 'Sesame into the Gulf', product: 'White Sesame', quantity: '40 MT', origin: 'Nigeria', destination: 'United Arab Emirates', buyer: 'Dubai FoodLink Imports', exporter: 'Northstar Exporters', description: 'A Gulf importer needs verified sesame supply with quality documents before committing.' },
  { id: 'cocoa', name: 'Traceable cocoa for France', product: 'Fermented Cocoa', quantity: '20 MT', origin: 'Cote d’Ivoire', destination: 'France', buyer: 'Paris Cacao & Coffee House', exporter: 'Abidjan Cacao Cooperative', description: 'A specialty buyer is looking for a traceable cocoa partner for a new season.' },
];

const simulationRuns = new Map();
const simulationStages = ['discover', 'verify', 'match', 'transact', 'finance', 'prepare', 'move', 'settle', 'learn'];

loadPersistentData();

function createSimulation(scenarioId, role) {
  const scenario = simulationScenarios.find((item) => item.id === scenarioId) || simulationScenarios[0];
  const id = `sim_${Date.now()}`;
  const run = {
    id, scenarioId: scenario.id, role: role === 'exporter' ? 'exporter' : 'buyer', stageIndex: 0, status: 'active', scenario,
    trust: 22, progress: 8, events: [{ stage: 'discover', title: 'Simulation started', detail: `${scenario.product} requirement opened for ${scenario.quantity}.`, actor: 'Borderless', time: 'Just now' }],
    messages: [], documents: [], milestones: [], quote: null, createdAt: Date.now(),
  };
  simulationRuns.set(id, run);
  return run;
}

app.get('/api/account/ops/status', (_req, res) => {
  const hasOpsUser = users.some((user) => user.role === 'ops');
  const envCodeConfigured = Boolean(process.env.OPS_ACCESS_CODE && String(process.env.OPS_ACCESS_CODE).trim());
  res.json({ hasOpsUser, envCodeConfigured, canClaimFirstRun: !hasOpsUser && !envCodeConfigured });
});

app.post('/api/account/otp/request', (req, res) => {
  const parsed = normalizeIdentifier(req.body?.identifier);
  if (!parsed) {
    return res.status(400).json({ error: 'Enter a valid email address or phone number with country code.' });
  }
  const code = String(crypto.randomInt(100000, 999999));
  otpChallenges.set(parsed.key, {
    codeHash: hashOtpCode(parsed.key, code),
    expiresAt: Date.now() + 10 * 60 * 1000,
    attempts: 0,
  });
  const payload = {
    ok: true,
    channel: parsed.kind,
    maskedTarget: parsed.masked,
    expiresInMinutes: 10,
  };
  // Preview fallback only when an external SMS/email OTP provider is not configured.
  if (process.env.OTP_PROVIDER_CONFIGURED !== 'true') {
    payload.previewCode = code;
    payload.previewNotice = 'Preview mode: enter this verification code directly (connect an SMS/email provider before live launch).';
  }
  res.json(payload);
});

app.post('/api/account/otp/verify', (req, res) => {
  const parsed = normalizeIdentifier(req.body?.identifier);
  const code = String(req.body?.code || '').trim();
  if (!parsed || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Enter a valid email/phone and 6-digit verification code.' });
  }
  const challenge = otpChallenges.get(parsed.key);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    otpChallenges.delete(parsed.key);
    return res.status(401).json({ error: 'Verification code expired. Request a new code.' });
  }
  if (challenge.attempts >= 5) {
    otpChallenges.delete(parsed.key);
    return res.status(429).json({ error: 'Too many incorrect attempts. Request a new code.' });
  }
  const expected = Buffer.from(challenge.codeHash, 'hex');
  const submitted = Buffer.from(hashOtpCode(parsed.key, code), 'hex');
  if (expected.length !== submitted.length || !crypto.timingSafeEqual(expected, submitted)) {
    challenge.attempts += 1;
    return res.status(401).json({ error: 'Verification code is incorrect.' });
  }
  otpChallenges.delete(parsed.key);

  let user = users.find((item) =>
    (parsed.kind === 'email' && item.email && item.email.toLowerCase() === parsed.value)
    || (parsed.kind === 'phone' && item.phone && item.phone.replace(/\D+/g, '') === parsed.value.replace(/\D+/g, ''))
  );

  const requestedRole = ['buyer', 'supplier'].includes(req.body?.role) ? req.body.role : '';
  const requestedCompanyId = String(req.body?.companyId || '').trim();
  const validCompany = requestedCompanyId ? businesses.find((b) => b.id === requestedCompanyId) : null;

  if (!user) {
    const fallbackName = String(req.body?.name || '').trim() || (validCompany ? validCompany.name : parsed.value);
    const derivedRole = requestedRole || (validCompany?.role === 'supplier' ? 'supplier' : 'buyer');
    user = {
      id: `u_${crypto.randomUUID()}`,
      name: fallbackName.slice(0, 100),
      email: parsed.kind === 'email' ? parsed.value : '',
      phone: parsed.kind === 'phone' ? parsed.value : '',
      role: derivedRole,
      companyId: validCompany ? validCompany.id : '',
      savedCompanyIds: [],
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    persistData();
  } else {
    let changed = false;
    if (req.body?.name && !user.name) { user.name = String(req.body.name).trim().slice(0, 100); changed = true; }
    if (user.role !== 'ops' && requestedRole && !user.companyId) { user.role = requestedRole; changed = true; }
    if (validCompany && user.role !== 'ops' && !user.companyId) { user.companyId = validCompany.id; changed = true; }
    if (changed) persistData();
  }

  startUserSession(res, user, req);
  res.json({ item: publicUser(user) });
});

app.post('/api/account/company', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const companyId = String(req.body?.companyId || '').trim();
  const business = businesses.find((b) => b.id === companyId);
  if (!business) return res.status(404).json({ error: 'Selected company not found.' });
  user.companyId = business.id;
  if (user.role !== 'ops') user.role = business.role === 'supplier' ? 'supplier' : 'buyer';
  persistData();
  res.json({ item: publicUser(user) });
});

app.post('/api/account/ops/claim', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const hasOpsUser = users.some((u) => u.role === 'ops');
  const envCode = String(process.env.OPS_ACCESS_CODE || '').trim();
  const submittedCode = String(req.body?.accessCode || '').trim();

  if (envCode) {
    const a = Buffer.from(envCode);
    const b = Buffer.from(submittedCode);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ error: 'Invalid Ops access code.' });
    }
    user.role = 'ops';
    persistData();
    return res.json({ item: publicUser(user), message: 'Borderless Ops role enabled.' });
  }

  if (hasOpsUser) {
    if (user.role === 'ops') return res.json({ item: publicUser(user), message: 'You already have Borderless Ops access.' });
    return res.status(403).json({ error: 'An Ops account has already been claimed. Set OPS_ACCESS_CODE in server secrets to grant additional Ops access.' });
  }

  // First-run bootstrap: atomically grant Ops to the signed-in claimant once.
  user.role = 'ops';
  persistData();
  res.json({ item: publicUser(user), message: 'First-run Borderless Ops account claimed and locked.' });
});

app.post('/api/account/register', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const requestedRole = req.body?.role === 'supplier' ? 'supplier' : 'buyer';
  const companyId = String(req.body?.companyId || '').trim();
  const validCompany = companyId ? businesses.find((b) => b.id === companyId) : null;
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10) {
    return res.status(400).json({ error: 'Enter your name, a valid email, and a password with at least 10 characters.' });
  }
  if (users.some((user) => user.email === email)) return res.status(409).json({ error: 'An account with that email already exists.' });
  const credentials = createPasswordHash(password);
  const user = {
    id: `u_${crypto.randomUUID()}`,
    name,
    email,
    phone: String(req.body?.phone || '').trim().slice(0, 30),
    role: validCompany ? (validCompany.role === 'supplier' ? 'supplier' : 'buyer') : requestedRole,
    companyId: validCompany ? validCompany.id : '',
    ...credentials,
    savedCompanyIds: [],
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  persistData();
  startUserSession(res, user, req);
  res.status(201).json({ item: publicUser(user) });
});

app.post('/api/account/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const user = users.find((item) => item.email === email);
  if (!user || !user.hash || !user.salt) return res.status(401).json({ error: 'Email or password is incorrect. Try OTP sign-in if you registered with a code.' });
  const submittedHash = createPasswordHash(password, user.salt).hash;
  if (!crypto.timingSafeEqual(Buffer.from(submittedHash, 'hex'), Buffer.from(user.hash, 'hex'))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  startUserSession(res, user, req);
  res.json({ item: publicUser(user) });
});

app.post('/api/account/logout', (req, res) => {
  clearUserSession(req, res);
  res.json({ ok: true });
});

app.get('/api/account/me', (req, res) => {
  const user = findUserFromRequest(req);
  if (!user) return res.json({ authenticated: false, item: null });
  res.json({ authenticated: true, item: publicUser(user) });
});

app.get('/api/account/overview', (req, res) => {
  const user = findUserFromRequest(req);
  if (!user) return res.json({ authenticated: false, item: null, requests: [], savedCompanies: [], introductions: [] });
  const savedCompanies = (user.savedCompanyIds || []).map((id) => businesses.find((business) => business.id === id)).filter(Boolean);
  const introductions = researchIntroductions.filter((entry) => entry.userId === user.id).map((entry) => ({
    ...entry,
    company: businesses.find((business) => business.id === entry.businessId),
  }));
  res.json({
    authenticated: true,
    item: publicUser(user),
    requests: researchRequests.filter((request) => request.userId === user.id).map(getResearchDetails),
    savedCompanies,
    introductions,
  });
});

app.post('/api/account/saved-companies/:businessId', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const business = businesses.find((item) => item.id === req.params.businessId);
  if (!business) return res.status(404).json({ error: 'Company not found.' });
  const saved = Boolean(req.body?.saved);
  const existing = new Set(user.savedCompanyIds || []);
  if (saved) existing.add(business.id);
  else existing.delete(business.id);
  user.savedCompanyIds = [...existing];
  persistData();
  res.json({ item: business, saved });
});

app.get('/api/marketplace', (_req, res) => {
  res.json({ items: marketplaceProducts });
});

app.get('/api/rfqs', (req, res) => {
  const buyerBusinessId = String(req.query.buyerBusinessId || '').trim();
  const supplierBusinessId = String(req.query.supplierBusinessId || '').trim();
  const includeAll = req.query.includeAll === 'true';
  let items = rfqs;
  if (buyerBusinessId) {
    items = rfqs.filter((rfq) => rfq.buyerBusinessId === buyerBusinessId);
  } else if (supplierBusinessId) {
    items = rfqs.filter((rfq) =>
      ['live', 'quotes_in', 'accepted'].includes(rfq.status)
      && (rfq.assignedSuppliers || []).some((assignment) => assignment.businessId === supplierBusinessId)
    );
  } else if (!includeAll) {
    items = rfqs.filter((rfq) => ['live', 'quotes_in', 'accepted'].includes(rfq.status));
  }
  const enrichRfq = (rfq) => {
    const estimates = serviceRequests
      .filter((sr) => sr.scope === 'rfq_quote' && sr.rfqId === rfq.id && (!supplierBusinessId || sr.supplierBusinessId === supplierBusinessId));
    return { ...rfq, freightEstimates: estimates };
  };
  res.json({ items: items.map(enrichRfq) });
});

app.get('/api/config', (_req, res) => {
  res.json({
    products: productCatalog,
    ...configMeta,
  });
});

app.post('/api/admin/products', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const p = req.body || {};
  const name = String(p.name || '').trim();
  const hsCode = String(p.hsCode || '').trim();
  if (!name) return res.status(400).json({ error: 'Product name is required.' });
  const grades = Array.isArray(p.grades)
    ? p.grades.map((g) => String(g).trim()).filter(Boolean)
    : String(p.grades || '').split(',').map((g) => g.trim()).filter(Boolean);
  let standardSpecs = {};
  if (p.standardSpecs && typeof p.standardSpecs === 'object') {
    standardSpecs = Object.fromEntries(
      Object.entries(p.standardSpecs)
        .filter(([k, v]) => String(k).trim() && String(v).trim())
        .map(([k, v]) => [String(k).trim(), String(v).trim()])
    );
  } else if (typeof p.standardSpecsText === 'string') {
    p.standardSpecsText.split(',').forEach((pair) => {
      const [k, ...rest] = pair.split(':');
      if (k && rest.length) standardSpecs[k.trim()] = rest.join(':').trim();
    });
  }
  const entry = {
    id: `cat-${crypto.randomUUID().slice(0, 8)}`,
    name,
    hsCode,
    category: String(p.category || 'Agricultural').trim(),
    grades,
    standardSpecs,
    defaultPackaging: String(p.defaultPackaging || '').trim(),
  };
  productCatalog.unshift(entry);
  persistData();
  res.status(201).json({ item: entry });
});

app.delete('/api/admin/products/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const index = productCatalog.findIndex((item) => item.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Product template not found.' });
  productCatalog.splice(index, 1);
  persistData();
  res.json({ deleted: req.params.id });
});

app.get('/api/partners', (req, res) => {
  const serviceType = String(req.query.serviceType || '').trim();
  const items = serviceType
    ? partners.filter((partner) => (partner.serviceTypes || []).includes(serviceType))
    : partners;
  res.json({ items });
});

app.post('/api/admin/partners', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const p = req.body || {};
  const name = String(p.name || '').trim();
  const rawTypes = Array.isArray(p.serviceTypes)
    ? p.serviceTypes
    : String(p.serviceTypes || '').split(',');
  const allowedTypes = new Set(['logistics', 'quality', 'payment', 'intelligence']);
  const serviceTypes = [...new Set(rawTypes.map((t) => String(t).trim().toLowerCase()).filter((t) => allowedTypes.has(t)))];
  if (!name || !serviceTypes.length) {
    return res.status(400).json({ error: 'Partner name and at least one service type are required.' });
  }
  const countriesCovered = Array.isArray(p.countriesCovered)
    ? p.countriesCovered.map((c) => String(c).trim()).filter(Boolean)
    : String(p.countriesCovered || '').split(',').map((c) => c.trim()).filter(Boolean);
  const partner = {
    id: `pt-${crypto.randomUUID().slice(0, 8)}`,
    name,
    serviceTypes,
    countriesCovered,
    agreementTerms: String(p.agreementTerms || '').trim(),
    feeBasis: String(p.feeBasis || '').trim(),
    contactEmail: String(p.contactEmail || '').trim(),
    contactPhone: String(p.contactPhone || '').trim(),
    active: p.active !== false,
    createdAt: new Date().toISOString(),
  };
  partners.unshift(partner);
  persistData();
  res.status(201).json({ item: partner });
});

app.patch('/api/admin/partners/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const partner = partners.find((item) => item.id === req.params.id);
  if (!partner) return res.status(404).json({ error: 'Partner not found.' });
  const p = req.body || {};
  if (p.name !== undefined) partner.name = String(p.name).trim() || partner.name;
  if (p.serviceTypes !== undefined) {
    const rawTypes = Array.isArray(p.serviceTypes) ? p.serviceTypes : String(p.serviceTypes).split(',');
    const allowedTypes = new Set(['logistics', 'quality', 'payment', 'intelligence']);
    const parsed = [...new Set(rawTypes.map((t) => String(t).trim().toLowerCase()).filter((t) => allowedTypes.has(t)))];
    if (parsed.length) partner.serviceTypes = parsed;
  }
  if (p.countriesCovered !== undefined) {
    partner.countriesCovered = Array.isArray(p.countriesCovered)
      ? p.countriesCovered.map((c) => String(c).trim()).filter(Boolean)
      : String(p.countriesCovered).split(',').map((c) => c.trim()).filter(Boolean);
  }
  if (p.agreementTerms !== undefined) partner.agreementTerms = String(p.agreementTerms).trim();
  if (p.feeBasis !== undefined) partner.feeBasis = String(p.feeBasis).trim();
  if (p.contactEmail !== undefined) partner.contactEmail = String(p.contactEmail).trim();
  if (p.contactPhone !== undefined) partner.contactPhone = String(p.contactPhone).trim();
  if (typeof p.active === 'boolean') partner.active = p.active;
  persistData();
  res.json({ item: partner });
});

app.delete('/api/admin/partners/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const index = partners.findIndex((item) => item.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Partner not found.' });
  partners.splice(index, 1);
  persistData();
  res.json({ deleted: req.params.id });
});

app.get('/api/documents', (req, res) => {
  const ownerType = String(req.query.ownerType || '').trim();
  const ownerId = String(req.query.ownerId || '').trim();
  let items = documents;
  if (ownerType) items = items.filter((doc) => doc.ownerType === ownerType);
  if (ownerId) items = items.filter((doc) => doc.ownerId === ownerId);
  res.json({
    items: items.map(({ storageName, ...publicDoc }) => ({
      ...publicDoc,
      downloadUrl: `/api/documents/${encodeURIComponent(publicDoc.id)}/download`,
    })),
  });
});

app.post('/api/documents', (req, res) => {
  const p = req.body || {};
  const ownerType = String(p.ownerType || '').trim();
  const ownerId = String(p.ownerId || '').trim();
  const docType = String(p.docType || 'other').trim();
  const originalNameRaw = path.basename(String(p.fileName || '').trim()).replace(/[^\w.\- ()]/g, '_');
  const uploadedBy = String(p.uploadedBy || 'Member').trim().slice(0, 120);
  const contentBase64Raw = String(p.contentBase64 || '').trim();

  if (!['company', 'trade'].includes(ownerType) || !ownerId) {
    return res.status(400).json({ error: 'Valid owner type (company or trade) and owner ID are required.' });
  }
  if (!ALLOWED_DOC_TYPES.has(docType)) {
    return res.status(400).json({ error: 'Choose a valid document category.' });
  }
  if (!originalNameRaw || !contentBase64Raw) {
    return res.status(400).json({ error: 'Select a file to upload.' });
  }
  if (ownerType === 'company' && !businesses.some((b) => b.id === ownerId)) {
    return res.status(404).json({ error: 'Company not found.' });
  }
  if (ownerType === 'trade' && !opportunities.some((o) => o.id === ownerId)) {
    return res.status(404).json({ error: 'Trade not found.' });
  }

  const ext = path.extname(originalNameRaw).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    return res.status(400).json({ error: 'Allowed file types: PDF, PNG, JPG, CSV, or TXT.' });
  }
  const suppliedMime = String(p.mimeType || '').split(';')[0].trim().toLowerCase();
  if (suppliedMime && !ALLOWED_UPLOAD_MIME_TYPES.has(suppliedMime)) {
    return res.status(400).json({ error: 'Unsupported file format.' });
  }

  const base64Body = contentBase64Raw.replace(/^data:[^;]+;base64,/, '');
  let buffer;
  try {
    buffer = Buffer.from(base64Body, 'base64');
  } catch {
    return res.status(400).json({ error: 'Invalid file encoding.' });
  }
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
    return res.status(400).json({ error: 'File must be between 1 byte and 5 MB.' });
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const id = `doc_${crypto.randomUUID()}`;
  const storageName = `${id}${ext}`;
  const resolvedBase = path.resolve(UPLOAD_DIR);
  const resolvedTarget = path.resolve(resolvedBase, storageName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return res.status(400).json({ error: 'Invalid file destination.' });
  }
  fs.writeFileSync(resolvedTarget, buffer);

  const record = {
    id,
    ownerType,
    ownerId,
    docType,
    fileName: originalNameRaw.slice(0, 140),
    mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
    sizeBytes: buffer.length,
    storageName,
    uploadedBy,
    uploadedAt: new Date().toISOString(),
  };
  documents.unshift(record);
  if (ownerType === 'trade') {
    const trade = opportunities.find((o) => o.id === ownerId);
    if (trade) {
      trade.events = trade.events || [];
      trade.events.push({ type: 'document_uploaded', actor: uploadedBy, note: `Uploaded ${record.docType.replaceAll('_', ' ')}: ${record.fileName}`, at: record.uploadedAt });
    }
  }
  persistData();
  const { storageName: _hidden, ...publicDoc } = record;
  res.status(201).json({
    item: { ...publicDoc, downloadUrl: `/api/documents/${encodeURIComponent(id)}/download` },
  });
});

app.get('/api/documents/:id/download', (req, res) => {
  const doc = documents.find((item) => item.id === req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const resolvedBase = path.resolve(UPLOAD_DIR);
  const resolvedTarget = path.resolve(resolvedBase, path.basename(doc.storageName || ''));
  if (!resolvedTarget.startsWith(resolvedBase + path.sep) || !fs.existsSync(resolvedTarget)) {
    return res.status(404).json({ error: 'File is not available on disk.' });
  }
  const safeDownloadName = path.basename(doc.fileName).replace(/["\r\n]/g, '_');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  fs.createReadStream(resolvedTarget).pipe(res);
});

app.delete('/api/documents/:id', (req, res) => {
  const index = documents.findIndex((item) => item.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Document not found.' });
  const [doc] = documents.splice(index, 1);
  const resolvedBase = path.resolve(UPLOAD_DIR);
  const resolvedTarget = path.resolve(resolvedBase, path.basename(doc.storageName || ''));
  if (resolvedTarget.startsWith(resolvedBase + path.sep) && fs.existsSync(resolvedTarget)) {
    try { fs.unlinkSync(resolvedTarget); } catch { /* ignore cleanup error */ }
  }
  persistData();
  res.json({ deleted: doc.id });
});

app.get('/api/notifications/links', (req, res) => {
  const tradeId = String(req.query.tradeId || '').trim();
  const rfqId = String(req.query.rfqId || '').trim();
  const originHost = `${req.protocol}://${req.get('host')}`;
  if (tradeId) {
    const trade = opportunities.find((o) => o.id === tradeId);
    if (!trade) return res.status(404).json({ error: 'Trade not found.' });
    const buyer = businesses.find((b) => b.id === trade.buyerId);
    const supplier = businesses.find((b) => b.id === trade.supplierId);
    const tradeUrl = `${originHost}/opportunities.html?opportunity=${encodeURIComponent(trade.id)}`;
    const message = `Borderless update — Trade ${trade.id.toUpperCase()} (${trade.title}): stage is "${trade.status.replaceAll('_', ' ')}". Next action: ${trade.nextAction || 'Check tracker'}. Open: ${tradeUrl}`;
    const subject = `Borderless Trade ${trade.id.toUpperCase()}: ${trade.title}`;
    return res.json({
      tradeUrl,
      buyer: {
        name: buyer?.name || 'Buyer',
        phone: buyer?.phone || '',
        email: buyer?.email || '',
        whatsappUrl: buildSafeWhatsAppUrl(buyer?.phone, message),
        mailtoUrl: buildSafeMailtoUrl(buyer?.email, subject, message),
      },
      supplier: {
        name: supplier?.name || 'Exporter',
        phone: supplier?.phone || '',
        email: supplier?.email || '',
        whatsappUrl: buildSafeWhatsAppUrl(supplier?.phone, message),
        mailtoUrl: buildSafeMailtoUrl(supplier?.email, subject, message),
      },
      general: {
        whatsappUrl: buildSafeWhatsAppUrl('', message),
        mailtoUrl: buildSafeMailtoUrl('', subject, message),
      },
    });
  }
  if (rfqId) {
    const rfq = rfqs.find((r) => r.id === rfqId);
    if (!rfq) return res.status(404).json({ error: 'Request not found.' });
    const rfqUrl = `${originHost}/rfqs.html#request-${encodeURIComponent(rfq.id)}`;
    const message = `Borderless matched request — ${rfq.title} (${rfq.qty} MT, ${rfq.locationLabel}). Submit or review quote: ${rfqUrl}`;
    const subject = `Borderless Request ${rfq.id}: ${rfq.title}`;
    const matched = (rfq.assignedSuppliers || []).map((entry) => {
      const b = businesses.find((item) => item.id === entry.businessId);
      return {
        businessId: entry.businessId,
        name: b?.name || entry.name,
        whatsappUrl: buildSafeWhatsAppUrl(b?.phone, message),
        mailtoUrl: buildSafeMailtoUrl(b?.email, subject, message),
      };
    });
    return res.json({ rfqUrl, matched, general: { whatsappUrl: buildSafeWhatsAppUrl('', message), mailtoUrl: buildSafeMailtoUrl('', subject, message) } });
  }
  res.status(400).json({ error: 'Provide tradeId or rfqId.' });
});

const INSIGHTS_CACHE_FILE = path.join(DATA_DIRECTORY, 'market-insights-cache.json');
let cachedMarketInsights = null;
let lastMarketInsightsTime = 0;
let pendingInsightsPromise = null;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function readPersistedMarketInsights() {
  try {
    if (!fs.existsSync(INSIGHTS_CACHE_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(INSIGHTS_CACHE_FILE, 'utf8'));
    if (raw && raw.item && typeof raw.cachedAt === 'number') {
      return raw;
    }
  } catch {
    // ignore corrupt cache file
  }
  return null;
}

function writePersistedMarketInsights(item, cachedAt) {
  try {
    fs.mkdirSync(DATA_DIRECTORY, { recursive: true });
    const tmpFile = `${INSIGHTS_CACHE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify({ cachedAt, item }, null, 2), 'utf8');
    fs.renameSync(tmpFile, INSIGHTS_CACHE_FILE);
  } catch {
    // ignore disk cache write errors
  }
}

function getTradeDataSnapshot() {
  return {
    marketplaceProducts: marketplaceProducts.map((p) => ({
      name: p.name,
      exporter: p.exporter,
      grade: p.grade,
      country: p.country,
      region: p.region,
      pricePerMT: p.price,
    })),
    rfqs: rfqs.map((r) => ({
      title: r.title,
      role: r.role,
      status: r.status,
      quantityMT: r.qty,
      location: r.locationLabel,
      urgency: r.daysLabel,
    })),
    opportunities: opportunities.map((o) => ({
      title: o.title,
      status: o.status,
      priority: o.priority,
      dealValue: o.value,
      nextAction: o.nextAction,
    })),
    verifiedBusinessesCount: businesses.length,
    timestamp: new Date().toISOString(),
  };
}

function generateFallbackInsights(tradeData) {
  const urgentCount = tradeData.rfqs.filter((r) => r.urgency && r.urgency.toLowerCase().includes('urgent')).length;
  const topProduct = tradeData.marketplaceProducts[0] || { name: 'Hass Avocado', pricePerMT: 1250, country: 'Tanzania' };
  const topRfq = tradeData.rfqs[0] || { title: 'White sesame seed, 40 MT, FOB Lagos' };

  return {
    source: 'market_data_synthesis',
    generatedAt: new Date().toISOString(),
    headline: 'Weekly Market Pulse: Firm Pricing in East African Produce & Strong Gulf Sesame Corridors',
    weeklySentiment: urgentCount > 0 ? 'Surging Demand' : 'Steady Momentum',
    volumeTrendWoW: '+18.5% weekly inquiry velocity',
    summary: `Cross-border trade momentum across African agricultural corridors remains robust this week, driven by sustained European demand for East African avocados and accelerating West African oilseed requests into Gulf markets. Grade A benchmark pricing sits firm at $${topProduct.pricePerMT}/MT, with ${urgentCount} high-priority buyer tenders requiring rapid fulfillment.`,
    highlights: [
      { metric: 'Highest Velocity', value: topRfq.title.split(',')[0], change: 'Urgent 48h RFQ window' },
      { metric: 'Benchmark Value', value: `${topProduct.name} ($${topProduct.pricePerMT}/MT)`, change: `${topProduct.country} origin` },
      { metric: 'Verified Counterparties', value: `${tradeData.verifiedBusinessesCount} active trading houses`, change: '100% verified status' },
    ],
    commodityTrends: tradeData.marketplaceProducts.slice(0, 5).map((p, idx) => {
      const directions = ['up', 'up', 'stable', 'up', 'stable'];
      const labels = ['+5.2% this week', '+3.8% this week', 'Firm pricing', '+2.4% this week', 'Stable supply'];
      const pressures = ['High Demand', 'High Urgency', 'Steady Flow', 'Surging', 'Active'];
      const drivers = [
        'Strong export packaging and Q3 cold-chain allocation driving premium pricing.',
        'High purity specification inquiries (>99%) from Middle Eastern and European processors.',
        'Firm export contract negotiations under CIF and FOB terms with standard phytosanitary clearances.',
        'Regional logistics balancing regional warehouse inventory and port throughput.',
        'Active mill and processing plant demand sustaining steady quote turnaround.',
      ];
      return {
        commodity: p.name,
        priceBenchmark: `$${p.pricePerMT ? p.pricePerMT.toLocaleString() : '640'} / MT (${p.grade})`,
        trendDirection: directions[idx % directions.length],
        trendLabel: labels[idx % labels.length],
        demandPressure: pressures[idx % pressures.length],
        origin: p.country,
        keyDriver: drivers[idx % drivers.length],
      };
    }),
    tradeCorridors: [
      {
        corridor: 'East Africa (Tanzania/Kenya) → Northern Europe (Rotterdam)',
        commodityFocus: 'Hass Avocado & Specialty Produce',
        activityStatus: 'High Volume Reefer Booking',
        insight: 'Strict adherence to temperature monitoring and pre-cooling schedules is securing high realization rates for Tanzanian exporters.',
      },
      {
        corridor: 'West Africa (Nigeria/Benin) → Gulf Region (Jeddah/Dubai)',
        commodityFocus: 'White Sesame Seed & Raw Cashew Nut',
        activityStatus: 'Accelerating Q3 Tenders',
        insight: 'High purity certifications (>99%) and FOB Lagos dispatch availability are trading at a 4-6% price premium over generic lots.',
      },
      {
        corridor: 'East Africa Inter-Regional (Uganda/Tanzania → Kenya)',
        commodityFocus: 'Yellow Maize & Staple Grains',
        activityStatus: 'Rapid Spot Contracting',
        insight: 'Regional millers are expediting KEBS quality verification to lock in 60 MT lots before regional harvest adjustments.',
      },
    ],
    actionableAdvice: [
      'Exporters: Lock in cold-chain reefer space at Mombasa and Dar es Salaam early to hedge peak season freight surcharges.',
      'Buyers: Request laboratory moisture analysis and SGS certificates upfront to accelerate 48-hour RFQ closures.',
      'Operations: Utilize Borderless verified trading documentation to eliminate counterparty risk in initial cross-border contracts.',
    ],
  };
}

function classifyGeminiError(error) {
  const msg = String(error?.message || '');
  const status = Number(error?.status || error?.code) || (
    /429|RESOURCE_EXHAUSTED|quota/i.test(msg) ? 429 :
    /403|PERMISSION_DENIED/i.test(msg) ? 403 :
    /400|API_KEY_INVALID|INVALID_ARGUMENT/i.test(msg) ? 400 :
    /timed out/i.test(msg) ? 504 : 502
  );
  if (status === 429) {
    return {
      status: 429,
      message: 'Market brief AI quota has been reached for now. Check billing or retry shortly in Settings > Secrets.'
    };
  }
  if (status === 403 || status === 400) {
    return {
      status,
      message: 'Please verify your Gemini API key in Settings > Secrets to generate live market insights.'
    };
  }
  if (status === 504) {
    return {
      status: 504,
      message: 'Market insights request timed out. Please try refreshing again.'
    };
  }
  return {
    status: 502,
    message: 'Unable to generate live market insights right now. Please try again.'
  };
}

async function analyzeMarketTrendsWithGemini(tradeData) {
  const gemini = getGeminiClient();
  if (!gemini) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.status = 503;
    throw err;
  }

  const prompt = `You are the Lead Market Economist and Trade Intelligence Analyst at Borderless (the African cross-border trade operating system).
Analyze this live snapshot of current marketplace commodities, buyer RFQs, and trade opportunities:
${JSON.stringify(tradeData, null, 2)}

Generate a structured weekly market trends report. Provide an authentic, professional analysis of market dynamics, price trends, corridor flows, and actionable operational insights.`;

  const insightsSchema = {
    type: 'object',
    properties: {
      headline: { type: 'string' },
      weeklySentiment: { type: 'string' },
      volumeTrendWoW: { type: 'string' },
      summary: { type: 'string' },
      highlights: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            metric: { type: 'string' },
            value: { type: 'string' },
            change: { type: 'string' },
          },
          required: ['metric', 'value', 'change'],
        },
      },
      commodityTrends: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            commodity: { type: 'string' },
            priceBenchmark: { type: 'string' },
            trendDirection: { type: 'string' },
            trendLabel: { type: 'string' },
            demandPressure: { type: 'string' },
            origin: { type: 'string' },
            keyDriver: { type: 'string' },
          },
          required: ['commodity', 'priceBenchmark', 'trendDirection', 'trendLabel', 'demandPressure', 'origin', 'keyDriver'],
        },
      },
      tradeCorridors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            corridor: { type: 'string' },
            commodityFocus: { type: 'string' },
            activityStatus: { type: 'string' },
            insight: { type: 'string' },
          },
          required: ['corridor', 'commodityFocus', 'activityStatus', 'insight'],
        },
      },
      actionableAdvice: {
        type: 'array',
        items: { type: 'string' },
      },
    },
    required: ['headline', 'weeklySentiment', 'volumeTrendWoW', 'summary', 'highlights', 'commodityTrends', 'tradeCorridors', 'actionableAdvice'],
  };

  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error('Gemini API call timed out after 20000ms');
      err.status = 504;
      reject(err);
    }, 20000);
  });

  try {
    const callPromise = gemini.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: insightsSchema,
      },
      store: false,
    });

    const interaction = await Promise.race([callPromise, timeoutPromise]);
    const text = interaction.output_text?.trim();
    if (!text) {
      const err = new Error('Empty response from market insights model');
      err.status = 502;
      throw err;
    }

    const parsed = JSON.parse(text);
    parsed.source = 'gemini_ai';
    parsed.generatedAt = new Date().toISOString();
    return parsed;
  } finally {
    clearTimeout(timerId);
  }
}

app.get('/api/market-insights', async (req, res) => {
  const forceRefresh = req.query.refresh === 'true';
  const now = Date.now();

  if (!cachedMarketInsights) {
    const saved = readPersistedMarketInsights();
    if (saved) {
      cachedMarketInsights = saved.item;
      lastMarketInsightsTime = saved.cachedAt;
    }
  }

  if (!forceRefresh && cachedMarketInsights && now - lastMarketInsightsTime < CACHE_TTL_MS) {
    return res.json({ item: cachedMarketInsights, cached: true });
  }

  try {
    if (!pendingInsightsPromise) {
      const tradeData = getTradeDataSnapshot();
      pendingInsightsPromise = analyzeMarketTrendsWithGemini(tradeData)
        .then((insights) => {
          const ts = Date.now();
          cachedMarketInsights = insights;
          lastMarketInsightsTime = ts;
          writePersistedMarketInsights(insights, ts);
          return insights;
        })
        .finally(() => {
          pendingInsightsPromise = null;
        });
    }

    const insights = await pendingInsightsPromise;
    return res.json({ item: insights, cached: false });
  } catch (error) {
    if (!forceRefresh && cachedMarketInsights) {
      return res.json({ item: cachedMarketInsights, cached: true, stale: true });
    }
    if (error?.status === 503) {
      return res.status(503).json({
        error: 'Gemini API key is not set. Add GEMINI_API_KEY in Settings > Secrets to load live market insights.',
      });
    }
    const classified = classifyGeminiError(error);
    return res.status(classified.status).json({ error: classified.message });
  }
});

function addBusinessDays(date, count) {
  const result = new Date(date);
  let remaining = count;
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    if (result.getDay() !== 0 && result.getDay() !== 6) remaining -= 1;
  }
  return result.toISOString();
}

function buildMatchReasons(request, business) {
  const searchTerms = request.product.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2);
  const category = business.categories.find((item) => searchTerms.some((term) => item.toLowerCase().includes(term) || term.includes(item.toLowerCase())));
  const market = [business.country, ...(business.markets || [])].find((item) => item.toLowerCase().includes(request.market.toLowerCase()) || request.market.toLowerCase().includes(item.toLowerCase()));
  const reasons = [];
  if (category) reasons.push(`Lists ${category}`);
  if (market) reasons.push(`Serves ${market}`);
  if (business.verificationStatus === 'verified') reasons.push('Business is verified');
  return reasons.length ? reasons : ['Selected by a Borderless researcher for manual review'];
}

function getResearchDetails(request) {
  const { internalNotes, userId, ...publicRequest } = request;
  const results = request.resultBusinessIds
    .map((id) => businesses.find((business) => business.id === id))
    .filter(Boolean)
    .map((business) => {
      const review = (request.resultReviews || []).find((item) => item.businessId === business.id);
      return {
        ...business,
        tradeActivity: business.opportunities >= 6 ? 'High' : business.opportunities >= 3 ? 'Medium' : 'Emerging',
        recentActivity: `${business.opportunities} recorded opportunities`,
        matchReasons: review?.reasons || buildMatchReasons(request, business),
        matchSource: review?.source || 'Borderless research team',
        reviewedAt: review?.reviewedAt || request.completedAt,
        products: marketplaceProducts.filter((product) =>
          product.exporter.toLowerCase().includes(business.name.split(' ')[0].toLowerCase())
        ),
      };
    });
  return { ...publicRequest, results };
}

app.get('/api/research-requests', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  res.json({ items: researchRequests.filter((request) => request.userId === user.id).map(getResearchDetails) });
});

app.post('/api/research-requests', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const payload = req.body || {};
  const type = String(payload.type || 'buyers');
  const product = String(payload.product || '').trim();
  const market = String(payload.market || '').trim();
  if (!['buyers', 'suppliers'].includes(type) || !product || !market) {
    return res.status(400).json({ error: 'Choose a buyer or supplier search and provide a product and market.' });
  }
  const request = {
    id: `BR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    userId: user.id,
    type,
    product,
    market,
    origin: String(payload.origin || '').trim(),
    hsCode: String(payload.hsCode || '').trim(),
    status: 'researching',
    assignedTo: 'Borderless research team',
    submittedAt: new Date().toISOString(),
    expectedResponseAt: addBusinessDays(new Date(), 2),
    internalNotes: [],
    resultBusinessIds: [],
  };
  researchRequests.unshift(request);
  persistData();
  res.status(201).json({ item: getResearchDetails(request) });
});

app.get('/api/research-requests/:id', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const request = researchRequests.find((item) => item.id === req.params.id);
  if (!request) return res.status(404).json({ error: 'Research request not found.' });
  if (request.userId !== user.id) return res.status(403).json({ error: 'This request belongs to another account.' });
  res.json({ item: getResearchDetails(request) });
});

app.patch('/api/research-requests/:id', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const request = researchRequests.find((item) => item.id === req.params.id);
  if (!request) return res.status(404).json({ error: 'Research request not found.' });
  if (request.userId !== user.id) return res.status(403).json({ error: 'This request belongs to another account.' });
  if (request.status !== 'researching') return res.status(409).json({ error: 'Only requests still being researched can be changed.' });
  const payload = req.body || {};
  const type = String(payload.type || request.type);
  const product = String(payload.product || request.product).trim();
  const market = String(payload.market || request.market).trim();
  if (!['buyers', 'suppliers'].includes(type) || !product || !market) return res.status(400).json({ error: 'Choose a buyer or supplier search and provide a product and market.' });
  request.type = type;
  request.product = product;
  request.market = market;
  request.origin = String(payload.origin ?? request.origin).trim();
  request.hsCode = String(payload.hsCode ?? request.hsCode).trim();
  request.updatedAt = new Date().toISOString();
  persistData();
  res.json({ item: getResearchDetails(request) });
});

app.post('/api/research-requests/:id/cancel', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const request = researchRequests.find((item) => item.id === req.params.id);
  if (!request) return res.status(404).json({ error: 'Research request not found.' });
  if (request.userId !== user.id) return res.status(403).json({ error: 'This request belongs to another account.' });
  if (!['researching', 'review'].includes(request.status)) return res.status(409).json({ error: 'This request can no longer be cancelled.' });
  request.status = 'cancelled';
  request.cancelledAt = new Date().toISOString();
  persistData();
  res.json({ item: getResearchDetails(request) });
});

app.post('/api/research-requests/:id/results', (req, res) => {
  const request = researchRequests.find((item) => item.id === req.params.id);
  const businessIds = Array.isArray(req.body?.businessIds) ? req.body.businessIds : [];
  const expectedRole = request?.type === 'buyers' ? 'buyer' : 'supplier';
  const validIds = [...new Set(businessIds.map(String))].filter((id) =>
    businesses.some((business) => business.id === id && business.role === expectedRole)
  );
  if (!request) return res.status(404).json({ error: 'Research request not found.' });
  if (!validIds.length) return res.status(400).json({ error: `Select at least one ${expectedRole} before publishing results.` });
  const reviewedAt = new Date().toISOString();
  request.resultBusinessIds = validIds;
  request.resultReviews = validIds.map((businessId) => ({
    businessId,
    reviewedAt,
    source: 'Borderless research team',
    reasons: buildMatchReasons(request, businesses.find((business) => business.id === businessId)),
  }));
  request.status = 'complete';
  request.completedAt = reviewedAt;
  persistData();
  res.json({ item: getResearchDetails(request) });
});

app.post('/api/research-requests/:id/introductions', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const request = researchRequests.find((item) => item.id === req.params.id && item.userId === user.id);
  if (!request) return res.status(404).json({ error: 'Research request not found.' });
  if (request.status !== 'complete') return res.status(409).json({ error: 'Wait until the research results are published before requesting an introduction.' });
  const businessId = String(req.body?.businessId || '');
  const message = String(req.body?.message || '').trim();
  if (!request.resultBusinessIds.includes(businessId)) return res.status(400).json({ error: 'Choose a company from this request’s results.' });
  if (!message) return res.status(400).json({ error: 'Add a short note for the Borderless team.' });
  const existing = researchIntroductions.find((item) => item.requestId === request.id && item.businessId === businessId && item.userId === user.id && item.status !== 'closed');
  if (existing) return res.status(409).json({ error: 'You already have an open introduction request for this company.' });
  const introduction = {
    id: `intro_${crypto.randomUUID().slice(0, 8)}`,
    requestId: request.id,
    businessId,
    userId: user.id,
    message,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  researchIntroductions.unshift(introduction);
  persistData();
  res.status(201).json({ item: { ...introduction, company: businesses.find((business) => business.id === businessId) } });
});

app.patch('/api/admin/research-requests/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const request = researchRequests.find((item) => item.id === req.params.id);
  if (!request) return res.status(404).json({ error: 'Research request not found.' });
  const assignedTo = String(req.body?.assignedTo || request.assignedTo).trim();
  const status = String(req.body?.status || request.status);
  if (!['researching', 'review'].includes(status)) return res.status(400).json({ error: 'Choose a supported research status.' });
  request.assignedTo = assignedTo || 'Borderless research team';
  request.status = status;
  const note = String(req.body?.internalNote || '').trim();
  if (note) request.internalNotes.push({ text: note, author: 'Borderless research team', createdAt: new Date().toISOString() });
  request.updatedAt = new Date().toISOString();
  persistData();
  res.json({ item: getResearchDetails(request) });
});

app.patch('/api/admin/research-introductions/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const introduction = researchIntroductions.find((item) => item.id === req.params.id);
  if (!introduction) return res.status(404).json({ error: 'Introduction request not found.' });
  const status = String(req.body?.status || '');
  if (!['reviewing', 'introduced', 'closed'].includes(status)) return res.status(400).json({ error: 'Choose a supported introduction status.' });
  introduction.status = status;
  introduction.updatedAt = new Date().toISOString();
  persistData();
  res.json({ item: introduction });
});

function sanitizeSafeFeedImage(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.startsWith('/assets/') || value.startsWith('assets/')) return value;
  if (/^https?:\/\//i.test(value)) return value.slice(0, 600);
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value) && value.length <= 4 * 1024 * 1024) {
    return value;
  }
  return '';
}

app.get('/api/feed', (req, res) => {
  const filterType = String(req.query.type || 'all').trim().toLowerCase();
  const query = String(req.query.q || '').trim().toLowerCase();
  const sortMode = String(req.query.sort || 'latest').trim().toLowerCase();

  let items = feedPosts.filter((post) => {
    const typeOk = filterType === 'all' || !filterType || post.type === filterType;
    const haystack = [
      post.name, post.authorRole, post.title, post.content, post.excerpt,
      post.category, post.corridor, post.serviceName, post.serviceCategory,
      post.serviceRegions, post.productName, post.productOrigin, post.rfqCommodity,
    ].filter(Boolean).join(' ').toLowerCase();
    const queryOk = !query || haystack.includes(query);
    return typeOk && queryOk;
  });

  if (sortMode === 'liked') {
    items = [...items].sort((a, b) => Number(b.stats?.likes || 0) - Number(a.stats?.likes || 0));
  } else if (sortMode === 'discussed') {
    items = [...items].sort((a, b) => (b.comments?.length || Number(b.stats?.comments || 0)) - (a.comments?.length || Number(a.stats?.comments || 0)));
  } else {
    items = [...items].sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  }

  res.json({ items });
});

app.post('/api/feed', (req, res) => {
  const payload = req.body || {};
  const allowedTypes = new Set(['update', 'article', 'service', 'product', 'rfq']);
  const type = allowedTypes.has(String(payload.type || '').toLowerCase()) ? String(payload.type).toLowerCase() : 'update';
  const content = String(payload.content || '').trim().slice(0, 6000);
  if (!content) {
    return res.status(400).json({ error: 'Post content is required.' });
  }
  const title = String(payload.title || '').trim().slice(0, 180);
  if (type === 'article' && !title) {
    return res.status(400).json({ error: 'Article headline is required.' });
  }
  const serviceName = String(payload.serviceName || '').trim().slice(0, 160);
  if (type === 'service' && !serviceName) {
    return res.status(400).json({ error: 'Service name is required.' });
  }

  const wordCount = content.split(/\s+/).filter(Boolean).length;
  const computedReadTime = type === 'article' ? `${Math.max(1, Math.round(wordCount / 180))} min read` : '';
  const excerptRaw = String(payload.excerpt || '').trim().slice(0, 320);

  const post = {
    id: `f${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
    type,
    name: String(payload.name || 'Borderless member').trim().slice(0, 100),
    authorRole: String(payload.authorRole || (type === 'service' ? 'Service provider' : type === 'article' ? 'Trade contributor' : 'Member')).trim().slice(0, 80),
    verified: Boolean(payload.verified),
    title,
    category: String(payload.category || '').trim().slice(0, 60),
    corridor: String(payload.corridor || '').trim().slice(0, 80),
    readTime: String(payload.readTime || computedReadTime).trim().slice(0, 30),
    excerpt: excerptRaw || (type === 'article' ? content.replace(/\s+/g, ' ').slice(0, 190) : ''),
    content,
    image: sanitizeSafeFeedImage(payload.image),
    serviceName,
    serviceCategory: String(payload.serviceCategory || '').trim().slice(0, 60),
    serviceRegions: String(payload.serviceRegions || '').trim().slice(0, 140),
    serviceFee: String(payload.serviceFee || '').trim().slice(0, 100),
    contactPhone: String(payload.contactPhone || '').trim().slice(0, 40),
    contactEmail: String(payload.contactEmail || '').trim().slice(0, 120),
    productName: String(payload.productName || '').trim().slice(0, 80),
    productOrigin: String(payload.productOrigin || '').trim().slice(0, 60),
    productPrice: String(payload.productPrice || '').trim().slice(0, 60),
    rfqCommodity: String(payload.rfqCommodity || '').trim().slice(0, 80),
    rfqQuantity: String(payload.rfqQuantity || '').trim().slice(0, 40),
    rfqDeadline: String(payload.rfqDeadline || '').trim().slice(0, 60),
    createdAt: Date.now(),
    comments: [],
    stats: { likes: 0, comments: 0, shares: 0, saves: 0, bookmarks: 0 },
  };

  feedPosts.unshift(post);
  persistData();
  return res.status(201).json({ item: post });
});

app.post('/api/feed/:id/comments', (req, res) => {
  const post = feedPosts.find((item) => item.id === req.params.id);
  if (!post) {
    return res.status(404).json({ error: 'Post not found.' });
  }
  const text = String(req.body?.text || '').trim().slice(0, 1000);
  if (!text) {
    return res.status(400).json({ error: 'Write a comment before posting.' });
  }
  const comment = {
    id: `c_${crypto.randomUUID().slice(0, 8)}`,
    authorName: String(req.body?.authorName || 'Borderless member').trim().slice(0, 80),
    authorRole: String(req.body?.authorRole || 'Member').trim().slice(0, 60),
    text,
    createdAt: Date.now(),
  };
  post.comments = Array.isArray(post.comments) ? post.comments : [];
  post.comments.push(comment);
  post.stats = {
    likes: Number(post.stats?.likes || 0),
    comments: post.comments.length,
    shares: Number(post.stats?.shares || 0),
    saves: Number(post.stats?.saves || 0),
    bookmarks: Number(post.stats?.bookmarks || 0),
  };
  persistData();
  return res.status(201).json({ item: comment, post });
});

app.post('/api/feed/:id/reactions', (req, res) => {
  const postId = req.params.id;
  const action = String(req.body?.action || '').trim();
  const active = Boolean(req.body?.active);
  const statKey = REACTION_STAT_MAP[action];

  if (!statKey) {
    return res.status(400).json({ error: 'Invalid reaction action.' });
  }

  const post = feedPosts.find((item) => item.id === postId);
  if (!post) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  post.stats = {
    likes: Number(post.stats?.likes || 0),
    comments: Number(post.stats?.comments || 0),
    shares: Number(post.stats?.shares || 0),
    saves: Number(post.stats?.saves || 0),
    bookmarks: Number(post.stats?.bookmarks || 0),
  };

  const current = Number(post.stats[statKey] || 0);
  post.stats[statKey] = active ? current + 1 : Math.max(0, current - 1);
  persistData();
  return res.json({ item: post, action, active });
});

app.get('/api/businesses', (req, res) => {
  const query = String(req.query.q || '').trim().toLowerCase();
  const role = String(req.query.role || 'all');
  const status = String(req.query.status || 'all');
  const items = businesses.filter((business) => {
    const matchesQuery = !query || [business.name, business.country, ...business.categories].join(' ').toLowerCase().includes(query);
    const matchesRole = role === 'all' || business.role === role;
    const matchesStatus = status === 'all' || business.verificationStatus === status;
    return matchesQuery && matchesRole && matchesStatus;
  });
  res.json({ items });
});

app.post('/api/businesses', (req, res) => {
  const payload = req.body || {};
  if (!payload.name || !payload.role || !payload.country) return res.status(400).json({ error: 'Business name, role, and country are required.' });
  if (!['buyer', 'supplier'].includes(payload.role)) return res.status(400).json({ error: 'Choose buyer or supplier/exporter as your company role.' });
  const business = {
    id: `b${Date.now()}`, name: String(payload.name), role: String(payload.role), country: String(payload.country),
    markets: String(payload.markets || '').split(',').map((item) => item.trim()).filter(Boolean),
    categories: String(payload.categories || '').split(',').map((item) => item.trim()).filter(Boolean),
    registrationNumber: String(payload.registrationNumber || '').trim(),
    exportRegistration: String(payload.exportRegistration || '').trim(),
    warehouseLocation: String(payload.warehouseLocation || '').trim(),
    monthlyCapacity: String(payload.monthlyCapacity || '').trim(),
    pastExportMarkets: String(payload.pastExportMarkets || '').split(',').map((item) => item.trim()).filter(Boolean),
    verificationChecklist: { cacRegistration: false, exportRegistration: false, warehouseVisit: false, references: false, documentsSeen: false },
    verificationStatus: 'pending', yearEstablished: String(payload.yearEstablished || ''), certifications: [],
    description: String(payload.description || ''), productsListed: 0, rfqsCreated: 0, opportunities: 0,
  };
  businesses.unshift(business);
  verificationQueue.unshift({ id: `v${Date.now()}`, businessId: business.id, requestedAt: 'Just now', reason: 'New business submitted for verification' });
  persistData();
  res.status(201).json({ item: business });
});

function normalizeCsvList(input, limit = 12) {
  const arr = Array.isArray(input)
    ? input
    : String(input || '').split(',');
  return arr
    .map((entry) => String(entry || '').trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, limit);
}

function getProductsForBusiness(business) {
  if (!business || business.role !== 'supplier') return [];
  const firstToken = String(business.name || '').split(' ')[0].toLowerCase();
  return marketplaceProducts.filter((product) => {
    if (product.exporterBusinessId && product.exporterBusinessId === business.id) return true;
    return Boolean(firstToken && String(product.exporter || '').toLowerCase().includes(firstToken));
  });
}

function getRfqsForBusiness(business) {
  if (!business) return [];
  if (business.role === 'buyer') {
    return rfqs.filter((rfq) => rfq.buyerBusinessId === business.id);
  }
  return rfqs.filter((rfq) => {
    const matched = (rfq.assignedSuppliers || []).some((entry) => entry.businessId === business.id);
    const quoted = (rfq.quotes || []).some((quote) => quote.supplierBusinessId === business.id);
    return matched || quoted;
  });
}

function getTradesForBusiness(business) {
  if (!business) return [];
  return opportunities.filter((opp) => (
    business.role === 'buyer' ? opp.buyerId === business.id : opp.supplierId === business.id
  ));
}

app.get('/api/businesses/:id', (req, res) => {
  const business = businesses.find((item) => item.id === req.params.id);
  if (!business) return res.status(404).json({ error: 'Business not found.' });
  const products = getProductsForBusiness(business);
  const businessRfqs = getRfqsForBusiness(business);
  const trades = getTradesForBusiness(business);
  res.json({ item: { ...business, products, rfqs: businessRfqs, trades } });
});

app.patch('/api/businesses/:id', (req, res) => {
  const business = businesses.find((item) => item.id === req.params.id);
  if (!business) return res.status(404).json({ error: 'Business not found.' });
  const p = req.body || {};
  if (p.phone !== undefined) business.phone = String(p.phone).trim().slice(0, 40);
  if (p.email !== undefined) business.email = String(p.email).trim().slice(0, 120);
  if (p.description !== undefined) business.description = String(p.description).trim().slice(0, 600);
  if (p.warehouseLocation !== undefined) business.warehouseLocation = String(p.warehouseLocation).trim().slice(0, 160);
  if (p.monthlyCapacity !== undefined) business.monthlyCapacity = String(p.monthlyCapacity).trim().slice(0, 40);
  if (p.registrationNumber !== undefined) business.registrationNumber = String(p.registrationNumber).trim().slice(0, 80);
  if (p.exportRegistration !== undefined) business.exportRegistration = String(p.exportRegistration).trim().slice(0, 80);
  if (p.yearEstablished !== undefined) business.yearEstablished = String(p.yearEstablished).trim().slice(0, 12);
  if (p.markets !== undefined) business.markets = normalizeCsvList(p.markets, 16);
  if (p.categories !== undefined) business.categories = normalizeCsvList(p.categories, 16);
  if (p.certifications !== undefined) business.certifications = normalizeCsvList(p.certifications, 16);
  persistData();
  res.json({ item: business, message: 'Company contact and details saved.' });
});

app.patch('/api/admin/businesses/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const business = businesses.find((item) => item.id === req.params.id);
  if (!business) return res.status(404).json({ error: 'Business not found.' });
  const p = req.body || {};
  if (typeof p.isFounderOwned === 'boolean') business.isFounderOwned = p.isFounderOwned;
  if (p.phone !== undefined) business.phone = String(p.phone).trim().slice(0, 40);
  if (p.email !== undefined) business.email = String(p.email).trim().slice(0, 120);
  persistData();
  res.json({ item: business });
});

app.post('/api/marketplace', (req, res) => {
  const payload = req.body || {};
  if (!payload.name || !payload.exporter || !payload.country) return res.status(400).json({ error: 'Product name, exporter, and country are required.' });
  const exporterBusinessId = String(payload.exporterBusinessId || '').trim();
  const product = {
    id: `p${Date.now()}`,
    name: String(payload.name).trim(),
    exporter: String(payload.exporter).trim(),
    ...(exporterBusinessId ? { exporterBusinessId } : {}),
    grade: String(payload.grade || 'Specification pending').trim(),
    country: String(payload.country).trim(),
    region: String(payload.region || 'all').trim(),
    price: Number(payload.price || 0),
    image: payload.image || commodityImages.pulses,
    order: marketplaceProducts.length + 1,
  };
  marketplaceProducts.unshift(product);
  if (exporterBusinessId) {
    const owner = businesses.find((b) => b.id === exporterBusinessId);
    if (owner) owner.productsListed = Number(owner.productsListed || 0) + 1;
  }
  persistData();
  res.status(201).json({ item: product });
});

app.post('/api/rfqs', (req, res) => {
  const payload = req.body || {};
  const qty = Number(payload.qty);
  const targetPrice = Number(payload.targetPrice);
  if (!payload.title || !Number.isFinite(qty) || qty <= 0 || !payload.origin || !payload.destination || !Number.isFinite(targetPrice) || targetPrice <= 0) {
    return res.status(400).json({ error: 'Product, positive quantity, origin, destination, and positive target price are required.' });
  }
  const buyer = businesses.find((business) => business.id === payload.buyerBusinessId && business.role === 'buyer' && business.verificationStatus === 'verified');
  if (!buyer) return res.status(403).json({ error: 'A verified buyer business is required to publish an RFQ.' });
  const currency = ['USD', 'EUR', 'AED', 'NGN', 'CNY'].includes(payload.currency) ? payload.currency : 'USD';
  const incoterm = ['FOB', 'CFR', 'CIF', 'FCA', 'EXW'].includes(payload.incoterm) ? payload.incoterm : 'FOB';
  const rfq = {
    id: `r${Date.now()}`, buyerBusinessId: buyer.id, buyerName: buyer.name, role: 'buyer', status: 'under_review',
    qty, order: 0, title: String(payload.title).trim(), origin: String(payload.origin).trim(), destination: String(payload.destination).trim(),
    grade: String(payload.grade || '').trim(), destinationPort: String(payload.destinationPort || '').trim(), packaging: String(payload.packaging || '').trim(),
    targetPrice, currency, incoterm, deliveryWindow: String(payload.deliveryWindow || payload.deadline || '').trim(),
    description: String(payload.description || 'Specifications to be confirmed.'),
    locationLabel: `${String(payload.origin).trim()} → ${String(payload.destination).trim()}`,
    daysLabel: payload.deliveryWindow || payload.deadline ? `Review · ${String(payload.deliveryWindow || payload.deadline).trim()}` : 'Under Borderless review',
    createdAt: new Date().toISOString(),
    qaMessages: [],
    assignedSuppliers: [], quotes: [], events: [{ type: 'request_submitted', actor: 'Buyer', note: 'Request submitted for Borderless review.', at: new Date().toISOString() }],
  };
  rfqs.unshift(rfq);
  persistData();
  res.status(201).json({ item: rfq });
});

app.post('/api/rfqs/:id/questions', (req, res) => {
  const rfq = rfqs.find((item) => item.id === req.params.id);
  if (!rfq) return res.status(404).json({ error: 'Request not found.' });
  const text = String(req.body?.text || '').trim().slice(0, 800);
  if (!text) return res.status(400).json({ error: 'Write a question or reply before sending.' });
  const authorRole = ['buyer', 'supplier', 'ops'].includes(req.body?.authorRole) ? req.body.authorRole : 'buyer';
  const authorName = String(req.body?.authorName || (authorRole === 'ops' ? 'Borderless ops' : authorRole === 'supplier' ? 'Verified exporter' : 'Buyer')).trim().slice(0, 80);
  const message = {
    id: `qa_${crypto.randomUUID().slice(0, 8)}`,
    authorRole,
    authorName,
    text,
    createdAt: new Date().toISOString(),
  };
  rfq.qaMessages = Array.isArray(rfq.qaMessages) ? rfq.qaMessages : [];
  rfq.qaMessages.push(message);
  rfq.events = Array.isArray(rfq.events) ? rfq.events : [];
  rfq.events.push({ type: 'qa_message', actor: authorName, note: text.slice(0, 140), at: message.createdAt });
  persistData();
  res.status(201).json({ item: message, rfq });
});

app.post('/api/admin/rfqs/:id/review', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const rfq = rfqs.find((item) => item.id === req.params.id);
  const decision = req.body?.decision;
  if (!rfq) return res.status(404).json({ error: 'Request not found.' });
  if (rfq.status !== 'under_review' || !['approve', 'reject'].includes(decision)) return res.status(409).json({ error: 'This request is not awaiting review.' });
  const note = String(req.body?.note || '').trim();
  if (decision === 'reject' && !note) return res.status(400).json({ error: 'Add a reason before returning a request to the buyer.' });
  const benchmarkAmount = Number(req.body?.priceBenchmark);
  if (req.body?.priceBenchmark && (!Number.isFinite(benchmarkAmount) || benchmarkAmount <= 0)) return res.status(400).json({ error: 'Enter a positive benchmark price per metric ton.' });
  if (req.body?.priceBenchmark) {
    rfq.priceBenchmark = {
      amount: benchmarkAmount,
      currency: ['USD', 'EUR', 'AED', 'NGN', 'CNY'].includes(req.body?.benchmarkCurrency) ? req.body.benchmarkCurrency : rfq.currency,
      source: String(req.body?.benchmarkSource || 'Public data').trim(),
      addedBy: 'Borderless ops',
    };
  }
  rfq.status = decision === 'approve' ? 'awaiting_match' : 'closed';
  rfq.reviewNote = note;
  rfq.events = rfq.events || [];
  rfq.events.push({ type: decision === 'approve' ? 'request_approved' : 'request_returned', actor: 'Borderless ops', note: note || 'Request is ready for manual supplier matching.', at: new Date().toISOString() });
  persistData();
  res.json({ item: rfq });
});

app.post('/api/admin/rfqs/:id/match', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const rfq = rfqs.find((item) => item.id === req.params.id);
  if (!rfq) return res.status(404).json({ error: 'Request not found.' });
  if (rfq.status !== 'awaiting_match') return res.status(409).json({ error: 'Approve the request before matching exporters.' });
  const supplierIds = [...new Set(Array.isArray(req.body?.supplierIds) ? req.body.supplierIds : [])];
  const reason = String(req.body?.reason || '').trim();
  if (supplierIds.length < 3 || supplierIds.length > 5 || !reason) return res.status(400).json({ error: 'Select 3 to 5 exporters and record why they were chosen.' });
  const suppliers = supplierIds.map((id) => businesses.find((business) => business.id === id && business.role === 'supplier' && business.verificationStatus === 'verified'));
  if (suppliers.some((supplier) => !supplier)) return res.status(400).json({ error: 'Only verified exporters can be matched.' });
  rfq.assignedSuppliers = suppliers.map((supplier) => ({ businessId: supplier.id, name: supplier.name, reason, sentAt: new Date().toISOString() }));
  rfq.status = 'live';
  rfq.matchingReason = reason;
  rfq.daysLabel = 'Live · accepting matched exporter quotes';
  rfq.events = rfq.events || [];
  rfq.events.push({ type: 'suppliers_matched', actor: 'Borderless ops', note: `Sent to ${suppliers.length} verified exporter${suppliers.length === 1 ? '' : 's'}. ${reason}`, at: new Date().toISOString() });
  persistData();
  res.json({ item: rfq });
});

app.post('/api/rfqs/:id/quotes', (req, res) => {
  const rfq = rfqs.find((item) => item.id === req.params.id);
  if (!rfq) return res.status(404).json({ error: 'RFQ not found.' });
  const buyer = businesses.find((business) => business.id === rfq.buyerBusinessId && business.role === 'buyer' && business.verificationStatus === 'verified');
  if (!buyer) return res.status(403).json({ error: 'A verified buyer request is required before exporters can quote.' });
  if (!['live', 'quotes_in'].includes(rfq.status)) return res.status(409).json({ error: 'This request is not accepting quotes.' });
  const supplier = businesses.find((business) => business.id === req.body?.supplierBusinessId && business.role === 'supplier' && business.verificationStatus === 'verified');
  if (!supplier) return res.status(403).json({ error: 'A verified exporter business is required to submit a quote.' });
  if (!(rfq.assignedSuppliers || []).some((assignment) => assignment.businessId === supplier.id)) return res.status(403).json({ error: 'Borderless ops must match your business to this request before you can quote.' });
  const price = Number(req.body?.price);
  const qty = Number(req.body?.qty);
  const validUntil = String(req.body?.validUntil || '').trim();
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0 || !String(req.body?.readyDate || '').trim() || !validUntil) {
    return res.status(400).json({ error: 'A positive price and volume, cargo-ready date, and quote-valid-until date are required.' });
  }
  if (!isValidTodayOrFutureDate(validUntil)) {
    return res.status(400).json({ error: 'Quote valid-until date must be today or a future date (YYYY-MM-DD).' });
  }
  const quote = {
    id: `q${Date.now()}`, supplierBusinessId: supplier.id, supplierName: supplier.name,
    price, currency: ['USD', 'EUR', 'AED', 'NGN', 'CNY'].includes(req.body?.currency) ? req.body.currency : rfq.currency,
    incoterm: ['FOB', 'CFR', 'CIF', 'FCA', 'EXW'].includes(req.body?.incoterm) ? req.body.incoterm : rfq.incoterm,
    qty, leadTime: String(req.body?.leadTime || '').trim(), readyDate: String(req.body?.readyDate || '').trim(),
    validUntil, notes: String(req.body?.notes || '').trim(),
    serviceRequests: req.body?.requestFreight === 'true' || req.body?.requestFreight === true ? ['logistics'] : [],
    status: 'submitted', createdAt: new Date().toISOString(),
  };
  rfq.quotes = Array.isArray(rfq.quotes) ? rfq.quotes : [];
  rfq.quotes.unshift(quote);
  rfq.status = 'quotes_in';
  const requestFreightChecked = req.body?.requestFreight === 'true' || req.body?.requestFreight === true;
  if (requestFreightChecked) {
    const alreadyExists = serviceRequests.some((sr) => sr.scope === 'rfq_quote' && sr.rfqId === rfq.id && sr.supplierBusinessId === supplier.id);
    if (!alreadyExists) {
      serviceRequests.unshift({
        id: `sr-fe-${crypto.randomUUID().slice(0, 8)}`,
        scope: 'rfq_quote',
        rfqId: rfq.id,
        rfqTitle: rfq.title,
        supplierBusinessId: supplier.id,
        supplierName: supplier.name,
        supplierPhone: supplier.phone || '',
        type: 'logistics',
        pickupLocation: supplier.warehouseLocation || rfq.origin || '',
        destinationPort: rfq.destinationPort || rfq.destination || '',
        incoterm: quote.incoterm,
        qty: quote.qty,
        notes: 'Requested while submitting quote',
        partnerId: '',
        partnerName: '',
        partnerQuote: '',
        feeEarned: 0,
        status: 'requested',
        requestedAt: quote.createdAt,
        updatedAt: quote.createdAt,
      });
    }
  }
  rfq.events = rfq.events || [];
  rfq.events.push({ type: 'quote_received', actor: 'Verified exporter', note: `${supplier.name} submitted a quote${requestFreightChecked ? ' (freight estimate requested)' : ''}.`, at: quote.createdAt });
  persistData();
  res.status(201).json({ item: quote });
});

app.post('/api/rfqs/:id/freight-estimate', (req, res) => {
  const rfq = rfqs.find((item) => item.id === req.params.id);
  if (!rfq) return res.status(404).json({ error: 'RFQ not found.' });
  const supplier = businesses.find((business) => business.id === req.body?.supplierBusinessId && business.role === 'supplier' && business.verificationStatus === 'verified');
  if (!supplier) return res.status(403).json({ error: 'A verified exporter is required to request a freight estimate.' });
  if (!(rfq.assignedSuppliers || []).some((assignment) => assignment.businessId === supplier.id)) {
    return res.status(403).json({ error: 'Ops must match your company to this request before requesting a freight estimate.' });
  }
  const pickupLocation = String(req.body?.pickupLocation || supplier.warehouseLocation || rfq.origin || '').trim().slice(0, 140);
  const destinationPort = String(req.body?.destinationPort || rfq.destinationPort || rfq.destination || '').trim().slice(0, 140);
  if (!pickupLocation || !destinationPort) {
    return res.status(400).json({ error: 'Pickup location and destination port are required.' });
  }
  const incoterm = ['FOB', 'CFR', 'CIF', 'FCA', 'EXW'].includes(req.body?.incoterm) ? req.body.incoterm : (rfq.incoterm || 'CIF');
  const notes = String(req.body?.notes || '').trim().slice(0, 500);
  const now = new Date().toISOString();
  const estimate = {
    id: `sr-fe-${crypto.randomUUID().slice(0, 8)}`,
    scope: 'rfq_quote',
    rfqId: rfq.id,
    rfqTitle: rfq.title,
    supplierBusinessId: supplier.id,
    supplierName: supplier.name,
    supplierPhone: supplier.phone || '',
    type: 'logistics',
    pickupLocation,
    destinationPort,
    incoterm,
    qty: Number(rfq.qty || 0),
    notes,
    partnerId: '',
    partnerName: '',
    partnerQuote: '',
    feeEarned: 0,
    status: 'requested',
    requestedAt: now,
    updatedAt: now,
  };
  serviceRequests.unshift(estimate);
  rfq.events = rfq.events || [];
  rfq.events.push({
    type: 'freight_estimate_requested',
    actor: supplier.name,
    note: `Requested haulage/freight estimate (${pickupLocation} → ${destinationPort}, ${incoterm}).`,
    at: now,
  });
  persistData();
  res.status(201).json({ item: estimate });
});

app.patch('/api/admin/freight-estimates/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const estimate = serviceRequests.find((item) => item.id === req.params.id && item.scope === 'rfq_quote');
  if (!estimate) return res.status(404).json({ error: 'Freight estimate request not found.' });
  const allowedStatuses = new Set(['requested', 'quoted', 'accepted', 'delivered']);
  if (req.body?.status && !allowedStatuses.has(req.body.status)) {
    return res.status(400).json({ error: 'Invalid estimate status.' });
  }
  const partner = req.body?.partnerId ? partners.find((p) => p.id === req.body.partnerId) : null;
  if (req.body?.partnerId !== undefined) {
    estimate.partnerId = partner ? partner.id : '';
    estimate.partnerName = partner ? partner.name : String(req.body?.partnerName || '').trim().slice(0, 120);
  }
  if (req.body?.partnerQuote !== undefined) estimate.partnerQuote = String(req.body.partnerQuote || '').trim().slice(0, 240);
  if (req.body?.feeEarned !== undefined) {
    const fee = Number(req.body.feeEarned);
    if (!Number.isFinite(fee) || fee < 0) return res.status(400).json({ error: 'Fee earned must be zero or positive.' });
    estimate.feeEarned = fee;
  }
  if (req.body?.status) estimate.status = req.body.status;
  else if (estimate.partnerQuote && estimate.status === 'requested') estimate.status = 'quoted';
  estimate.updatedAt = new Date().toISOString();

  const rfq = rfqs.find((item) => item.id === estimate.rfqId);
  if (rfq) {
    rfq.events = rfq.events || [];
    rfq.events.push({
      type: 'freight_estimate_updated',
      actor: 'Borderless ops',
      note: `Freight estimate for ${estimate.supplierName}: ${estimate.status}${estimate.partnerQuote ? ` (${estimate.partnerQuote})` : ''}.`,
      at: estimate.updatedAt,
    });
  }
  persistData();
  res.json({ item: estimate });
});

app.post('/api/rfqs/:id/quotes/:quoteId/accept', (req, res) => {
  const rfq = rfqs.find((item) => item.id === req.params.id);
  const quote = rfq?.quotes?.find((item) => item.id === req.params.quoteId);
  if (!rfq || !quote) return res.status(404).json({ error: 'RFQ or quote not found.' });
  const buyer = businesses.find((business) => business.id === rfq.buyerBusinessId && business.verificationStatus === 'verified');
  const supplier = businesses.find((business) => business.id === quote.supplierBusinessId && business.verificationStatus === 'verified');
  if (!buyer || !supplier) return res.status(409).json({ error: 'Both businesses must remain verified to accept a quote.' });
  if (!['live', 'quotes_in'].includes(rfq.status) || quote.status !== 'submitted') return res.status(409).json({ error: 'This request or quote has already been resolved.' });
  quote.status = 'accepted';
  rfq.quotes.filter((item) => item.id !== quote.id && item.status === 'submitted').forEach((item) => { item.status = 'not_selected'; });
  rfq.status = 'accepted';
  const acceptedAt = new Date().toISOString();
  const opportunity = {
    id: `o${Date.now()}`, title: `${rfq.title}, ${quote.qty} MT`, rfqId: rfq.id,
    buyerId: buyer.id, supplierId: supplier.id, status: 'quote_accepted', priority: 'medium',
    nextAction: 'Borderless ops: agree contract terms and book the inspection',
    value: `${quote.currency} ${(quote.price * quote.qty).toLocaleString()}`,
    tradeFee: 0,
    acceptedAt,
    updatedAt: 'Just now', quoteId: quote.id,
    messages: [{ id: `m${Date.now()}`, from: 'Borderless', text: `${supplier.name}'s quote was accepted at ${quote.currency} ${quote.price.toLocaleString()} / MT for ${quote.qty} MT.`, time: 'Just now' }],
    events: [{ type: 'quote_accepted', actor: 'Buyer', note: `${supplier.name}'s quote was accepted.`, at: acceptedAt }],
    milestones: [
      { id: 'quote_accepted', label: 'Quote accepted', owner: 'Buyer', status: 'complete' },
      { id: 'contract', label: 'Contract and payment terms', owner: 'Buyer + exporter', status: 'pending' },
      { id: 'inspection', label: 'Pre-shipment inspection', owner: 'Borderless ops + lab', status: 'pending' },
      { id: 'cargo', label: 'Cargo ready', owner: 'Exporter', status: 'pending' },
      { id: 'departure', label: 'Shipment departed', owner: 'Freight partner', status: 'pending' },
      { id: 'arrival', label: 'Arrived at destination', owner: 'Freight partner', status: 'pending' },
      { id: 'delivery', label: 'Delivery confirmed', owner: 'Buyer', status: 'pending' },
      { id: 'settlement', label: 'Payment settled with partner', owner: 'Buyer + licensed partner', status: 'pending' },
    ],
    qualityResult: 'pending',
    services: [
      { type: 'logistics', name: 'Logistics & fulfilment', status: quote.serviceRequests.includes('logistics') ? 'requested' : 'not_requested', requestedBy: quote.serviceRequests.includes('logistics') ? 'Exporter' : '', provider: '', partnerQuote: '', feeEarned: '' },
      { type: 'quality', name: 'Inspection & lab testing', status: 'not_requested', provider: '', partnerQuote: '', feeEarned: '' },
      { type: 'payment', name: 'Payments & finance referral', status: 'not_requested', provider: '', partnerQuote: '', feeEarned: '' },
      { type: 'intelligence', name: 'Market snapshot', status: 'not_requested', provider: 'Borderless ops', partnerQuote: '', feeEarned: '' },
    ],
  };
  opportunities.unshift(opportunity);
  persistData();
  res.status(201).json({ item: opportunity });
});

app.post('/api/businesses/:id/verification', (req, res) => {
  const business = businesses.find((item) => item.id === req.params.id);
  if (!business) return res.status(404).json({ error: 'Business not found.' });
  business.verificationStatus = 'pending';
  if (!verificationQueue.some((item) => item.businessId === business.id)) {
    verificationQueue.unshift({ id: `v${Date.now()}`, businessId: business.id, requestedAt: 'Just now', reason: 'Verification information submitted' });
  }
  res.json({ item: business, message: 'Verification submitted for review.' });
});

app.post('/api/v1/requests', (req, res) => {
  const p = req.body || {};
  if (!p.product || !p.volume || !p.destination) {
    return res.status(400).json({ error: 'Product, volume, and destination are required.' });
  }
  const buyerId = p.buyerCompanyId || p.buyerBusinessId || 'b13';
  const buyer = businesses.find((b) => b.id === buyerId);
  const origin = String(p.origin || 'Nigeria').trim();
  const destination = String(p.destination).trim();
  const rfq = {
    id: `rq_${crypto.randomUUID().slice(0, 8)}`,
    buyerBusinessId: buyerId,
    buyerName: buyer?.name || 'Buyer',
    role: 'buyer',
    title: String(p.product).trim(),
    grade: String(p.grade || '').trim(),
    description: String(p.specification || p.description || '').trim(),
    qty: Number(p.volume),
    packaging: String(p.packaging || '').trim(),
    origin,
    destination,
    locationLabel: `${origin} → ${destination}`,
    incoterm: ['FOB', 'CFR', 'CIF', 'FCA', 'EXW'].includes(p.incoterm) ? p.incoterm : 'FOB',
    targetPrice: Number(p.targetPrice || 0),
    currency: ['USD', 'EUR', 'AED', 'NGN', 'CNY'].includes(p.currency) ? p.currency : 'USD',
    deliveryWindow: String(p.deliveryWindow || '').trim(),
    daysLabel: 'Under Borderless review',
    status: 'under_review',
    assignedSuppliers: [],
    quotes: [],
    qaMessages: [],
    createdAt: new Date().toISOString(),
    events: [{ type: 'request_submitted', actor: 'Buyer', note: 'Submitted via unified API.', at: new Date().toISOString() }],
  };
  rfqs.unshift(rfq);
  persistData();
  res.status(201).json({ item: rfq });
});

app.get('/api/v1/requests', (_req, res) => {
  res.json({ items: rfqs, stages: tradeStages });
});

app.post('/api/v1/requests/:id/match', (req, res) => {
  const rfq = rfqs.find((item) => item.id === req.params.id);
  if (!rfq) return res.status(404).json({ error: 'Request not found.' });
  const supplierIds = Array.isArray(req.body?.supplierIds) ? [...new Set(req.body.supplierIds)].slice(0, 5) : [];
  if (!supplierIds.length) return res.status(400).json({ error: 'Select 1 to 5 suppliers to match.' });
  const reason = String(req.body?.reason || 'Manual supplier match').trim();
  rfq.assignedSuppliers = supplierIds.map((businessId) => ({
    businessId,
    name: businesses.find((b) => b.id === businessId)?.name || businessId,
    reason,
    sentAt: new Date().toISOString(),
  }));
  rfq.matchingReason = reason;
  rfq.status = 'live';
  rfq.events = rfq.events || [];
  rfq.events.push({ type: 'suppliers_matched', actor: 'Borderless ops', note: `Matched ${supplierIds.length} suppliers. ${reason}`, at: new Date().toISOString() });
  persistData();
  res.json({ item: rfq });
});

app.post('/api/v1/requests/:id/quotes', (req, res) => {
  const rfq = rfqs.find((item) => item.id === req.params.id);
  if (!rfq) return res.status(404).json({ error: 'Request not found.' });
  const p = req.body || {};
  const supplierId = String(p.supplierCompanyId || p.supplierBusinessId || '').trim();
  const price = Number(p.pricePerTonne ?? p.price);
  if (!supplierId || !Number.isFinite(price) || price <= 0) {
    return res.status(400).json({ error: 'Supplier and positive price per tonne are required.' });
  }
  const supplier = businesses.find((b) => b.id === supplierId);
  const quote = {
    id: `q_${crypto.randomUUID().slice(0, 8)}`,
    supplierBusinessId: supplierId,
    supplierName: supplier?.name || supplierId,
    price,
    currency: String(p.currency || rfq.currency || 'USD'),
    qty: Number(p.volume ?? p.qty ?? rfq.qty),
    incoterm: String(p.incoterm || rfq.incoterm || 'FOB'),
    readyDate: String(p.readyDate || '').trim(),
    validUntil: String(p.validUntil || '').trim(),
    notes: String(p.notes || '').trim(),
    serviceRequests: p.requestFreight ? ['logistics'] : [],
    status: 'submitted',
    createdAt: new Date().toISOString(),
  };
  rfq.quotes = Array.isArray(rfq.quotes) ? rfq.quotes : [];
  rfq.quotes.unshift(quote);
  rfq.status = 'quotes_in';
  persistData();
  res.status(201).json({ item: quote });
});

app.get('/api/v1/requests/:id/quotes', (req, res) => {
  const rfq = rfqs.find((item) => item.id === req.params.id);
  if (!rfq) return res.status(404).json({ error: 'Request not found.' });
  const quotes = (rfq.quotes || []).map((quote) => ({
    ...quote,
    supplier: businesses.find((business) => business.id === quote.supplierBusinessId),
  }));
  res.json({ items: quotes });
});

app.post('/api/v1/quotes/:id/accept', (req, res) => {
  let rfq = null;
  let quote = null;
  for (const r of rfqs) {
    const found = (r.quotes || []).find((q) => q.id === req.params.id);
    if (found) { rfq = r; quote = found; break; }
  }
  if (!rfq || !quote) return res.status(404).json({ error: 'Quote not found.' });
  quote.status = 'accepted';
  rfq.quotes.filter((item) => item.id !== quote.id && item.status === 'submitted').forEach((item) => { item.status = 'not_selected'; });
  rfq.status = 'accepted';
  const acceptedAt = new Date().toISOString();
  const trade = {
    id: `o${Date.now()}`,
    title: `${rfq.title}, ${quote.qty} MT`,
    rfqId: rfq.id,
    quoteId: quote.id,
    buyerId: rfq.buyerBusinessId,
    supplierId: quote.supplierBusinessId,
    status: 'quote_accepted',
    priority: 'medium',
    nextAction: 'Borderless ops: agree contract terms and book inspection',
    value: `${quote.currency} ${(quote.price * quote.qty).toLocaleString()}`,
    tradeFee: 0,
    acceptedAt,
    updatedAt: 'Just now',
    qualityResult: 'pending',
    messages: [{ id: `m${Date.now()}`, from: 'Borderless', text: `Quote ${quote.id} accepted.`, time: 'Just now' }],
    events: [{ type: 'quote_accepted', actor: 'Buyer', note: `Quote ${quote.id} accepted`, at: acceptedAt }],
    milestones: createTradeMilestones(),
    services: createTradeServices(),
  };
  opportunities.unshift(trade);
  persistData();
  res.status(201).json({ item: trade });
});

app.get('/api/v1/trades', (_req, res) => {
  res.json({
    items: opportunities.map((trade) => {
      const rfq = rfqs.find((r) => r.id === trade.rfqId);
      const quote = rfq?.quotes?.find((q) => q.id === trade.quoteId);
      return {
        ...trade,
        request: rfq || null,
        quote: quote || null,
        buyer: businesses.find((b) => b.id === trade.buyerId) || null,
        supplier: businesses.find((b) => b.id === trade.supplierId) || null,
      };
    }),
  });
});

app.get('/api/v1/trades/:id', (req, res) => {
  const trade = opportunities.find((item) => item.id === req.params.id);
  if (!trade) return res.status(404).json({ error: 'Trade not found.' });
  const rfq = rfqs.find((r) => r.id === trade.rfqId);
  const quote = rfq?.quotes?.find((q) => q.id === trade.quoteId);
  res.json({
    item: {
      ...trade,
      request: rfq || null,
      quote: quote || null,
      buyer: businesses.find((b) => b.id === trade.buyerId) || null,
      supplier: businesses.find((b) => b.id === trade.supplierId) || null,
      documents: documents.filter((d) => d.ownerType === 'trade' && d.ownerId === trade.id).map(({ storageName, ...rest }) => rest),
    },
    stages: tradeStages,
  });
});

app.post('/api/v1/trades/:id/stage', (req, res) => {
  const trade = opportunities.find((item) => item.id === req.params.id);
  if (!trade) return res.status(404).json({ error: 'Trade not found.' });
  if (!requireLocalAdmin(req, res)) return;
  const stage = String(req.body?.stage || '');
  const allowed = ['quote_accepted', 'contracting', 'inspection', 'cargo_ready', 'in_transit', 'arrived', 'delivered', 'settled', 'matching', 'cancelled'];
  if (!allowed.includes(stage)) return res.status(400).json({ error: 'Invalid trade stage.' });
  trade.status = stage;
  trade.updatedAt = 'Just now';
  trade.events = trade.events || [];
  trade.events.push({ type: 'stage_changed', actor: 'Borderless ops', note: `${stage}${req.body?.reason ? `: ${req.body.reason}` : ''}`, at: new Date().toISOString() });
  persistData();
  res.json({ item: trade });
});

app.post('/api/v1/trades/:id/services', (req, res) => {
  const trade = opportunities.find((item) => item.id === req.params.id);
  if (!trade) return res.status(404).json({ error: 'Trade not found.' });
  const rawType = String(req.body?.type || '').trim();
  const type = rawType === 'payments' || rawType === 'finance' ? 'payment' : rawType;
  if (!['logistics', 'quality', 'payment', 'intelligence'].includes(type)) {
    return res.status(400).json({ error: 'Invalid service type.' });
  }
  trade.services = Array.isArray(trade.services) ? trade.services : createTradeServices();
  const service = trade.services.find((s) => s.type === type);
  if (!service) return res.status(404).json({ error: 'Service pillar not found.' });
  service.status = 'requested';
  service.requestedBy = String(req.body?.requestedBy || 'Buyer');
  if (req.body?.partnerId) {
    const partner = partners.find((p) => p.id === req.body.partnerId);
    if (partner) { service.partnerId = partner.id; service.provider = partner.name; }
  }
  trade.events = trade.events || [];
  trade.events.push({ type: 'service_requested', actor: service.requestedBy, note: `${service.name} requested`, at: new Date().toISOString() });
  persistData();
  res.status(201).json({ item: service });
});

app.get('/api/opportunities', (_req, res) => {
  res.json({ items: opportunities });
});

app.get('/api/opportunities/:id', (req, res) => {
  const opportunity = opportunities.find((item) => item.id === req.params.id);
  if (!opportunity) return res.status(404).json({ error: 'Opportunity not found.' });
  const savedMilestones = Array.isArray(opportunity.milestones) ? opportunity.milestones : [];
  const legacyMilestoneIds = { inspection: 'quality', departure: 'departure', arrival: 'arrival', settlement: 'settlement' };
  opportunity.milestones = createTradeMilestones().map((milestone) => {
    const saved = savedMilestones.find((item) => item.id === milestone.id)
      || (legacyMilestoneIds[milestone.id] ? savedMilestones.find((item) => item.id === legacyMilestoneIds[milestone.id]) : null);
    return { ...milestone, ...(saved ? { status: saved.status } : {}) };
  });
  const savedServices = Array.isArray(opportunity.services) ? opportunity.services : [];
  const legacyServiceNames = { logistics: 'logistics', quality: 'quality', payment: 'payments', intelligence: 'intelligence' };
  opportunity.services = createTradeServices().map((service) => {
    const saved = savedServices.find((item) => item.type === service.type)
      || savedServices.find((item) => String(item.name || '').toLowerCase().includes(legacyServiceNames[service.type]));
    const status = { not_selected: 'not_requested', booked: 'accepted', complete: 'delivered' }[saved?.status] || saved?.status;
    return { ...service, ...(saved || {}), type: service.type, name: service.name, ...(['not_requested', 'requested', 'quoted', 'accepted', 'delivered'].includes(status) ? { status } : {}) };
  });
  if (!opportunity.qualityResult) opportunity.qualityResult = 'pending';
  const buyer = businesses.find((business) => business.id === opportunity.buyerId);
  const supplier = businesses.find((business) => business.id === opportunity.supplierId);
  const rfq = rfqs.find((item) => item.id === opportunity.rfqId);
  const quote = rfq?.quotes?.find((item) => item.id === opportunity.quoteId);
  res.json({ item: { ...opportunity, buyer, supplier, rfq, quote } });
});

function createTradeMilestones() {
  return [
    { id: 'quote_accepted', label: 'Quote accepted', owner: 'Buyer', status: 'complete' },
    { id: 'contract', label: 'Contract and payment terms', owner: 'Buyer + exporter', status: 'pending' },
    { id: 'inspection', label: 'Pre-shipment inspection', owner: 'Borderless ops + lab', status: 'pending' },
    { id: 'cargo', label: 'Cargo ready', owner: 'Exporter', status: 'pending' },
    { id: 'departure', label: 'Shipment departed', owner: 'Freight partner', status: 'pending' },
    { id: 'arrival', label: 'Arrived at destination', owner: 'Freight partner', status: 'pending' },
    { id: 'delivery', label: 'Delivery confirmed', owner: 'Buyer', status: 'pending' },
    { id: 'settlement', label: 'Payment settled with partner', owner: 'Buyer + licensed partner', status: 'pending' },
  ];
}

function createTradeServices() {
  return [
    { type: 'logistics', name: 'Logistics & fulfilment', status: 'not_requested', requestedBy: '', provider: '', partnerQuote: '', feeEarned: '' },
    { type: 'quality', name: 'Inspection & lab testing', status: 'not_requested', provider: '', partnerQuote: '', feeEarned: '' },
    { type: 'payment', name: 'Payments & finance referral', status: 'not_requested', provider: '', partnerQuote: '', feeEarned: '' },
    { type: 'intelligence', name: 'Market snapshot', status: 'not_requested', provider: 'Borderless ops', partnerQuote: '', feeEarned: '' },
  ];
}

app.post('/api/v1/services/:id/status', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const allowed = ['requested', 'quoted', 'accepted', 'delivered'];
  if (!allowed.includes(req.body?.status)) return res.status(400).json({ error: 'Invalid service status.' });
  for (const opportunity of opportunities) {
    const svc = (opportunity.services || []).find((s) => `${opportunity.id}:${s.type}` === req.params.id || s.id === req.params.id);
    if (svc) {
      svc.status = req.body.status;
      if (req.body.partnerQuote !== undefined) svc.partnerQuote = String(req.body.partnerQuote);
      if (req.body.partnerId !== undefined) {
        svc.partnerId = String(req.body.partnerId);
        const pt = partners.find((p) => p.id === svc.partnerId);
        if (pt) svc.provider = pt.name;
      }
      if (req.body.feeEarned !== undefined) svc.feeEarned = String(req.body.feeEarned);
      persistData();
      return res.json({ item: svc });
    }
  }
  return res.status(404).json({ error: 'Service request not found.' });
});

app.post('/api/opportunities/:id/services/request', (req, res) => {
  const opportunity = opportunities.find((item) => item.id === req.params.id);
  if (!opportunity) return res.status(404).json({ error: 'Trade not found.' });
  if (!Array.isArray(opportunity.services)) opportunity.services = createTradeServices();
  const type = String(req.body?.type || '').trim();
  const requestedBy = String(req.body?.requestedBy || 'Buyer').trim().slice(0, 60);
  const service = opportunity.services.find((item) => item.type === type);
  if (!service) return res.status(400).json({ error: 'Choose a valid service pillar.' });
  if (service.status === 'not_requested') {
    service.status = 'requested';
    service.requestedBy = requestedBy;
    if (!service.partnerId) {
      const matchedPartner = partners.find((p) => p.active !== false && (p.serviceTypes || []).includes(type));
      if (matchedPartner) {
        service.partnerId = matchedPartner.id;
        service.provider = matchedPartner.name;
      }
    }
    opportunity.events = opportunity.events || [];
    opportunity.events.push({
      type: 'service_requested',
      actor: requestedBy,
      note: `Requested ${service.name}${service.provider ? ` (${service.provider})` : ''}.`,
      at: new Date().toISOString(),
    });
    opportunity.updatedAt = 'Just now';
    persistData();
  }
  res.json({ item: service, opportunity });
});

app.post('/api/opportunities/:id/status', (req, res) => {
  const opportunity = opportunities.find((item) => item.id === req.params.id);
  const allowedStatuses = ['quote_accepted', 'contracting', 'inspection', 'cargo_ready', 'in_transit', 'arrived', 'delivered', 'settled', 'matching', 'cancelled'];
  if (!opportunity) return res.status(404).json({ error: 'Opportunity not found.' });
  if (!allowedStatuses.includes(req.body?.status)) return res.status(400).json({ error: 'Invalid opportunity status.' });
  const previousStatus = opportunity.status;
  const reason = String(req.body?.reason || '').trim();
  const stageOrder = allowedStatuses.slice(0, 8);
  if ((req.body.status === 'matching' || req.body.status === 'cancelled' || stageOrder.indexOf(req.body.status) < stageOrder.indexOf(previousStatus)) && !reason) {
    return res.status(400).json({ error: 'Add a reason when returning a trade to matching or cancelling it.' });
  }
  opportunity.status = req.body.status;
  opportunity.updatedAt = 'Just now';
  const nextActions = {
    quote_accepted: 'Borderless ops: agree contract terms and book inspection',
    contracting: 'Buyer and exporter: confirm contract and payment terms',
    inspection: 'Borderless ops: coordinate the partner lab inspection',
    cargo_ready: 'Exporter: prepare cargo and export documents',
    in_transit: 'Freight partner: update shipment movement',
    arrived: 'Buyer: confirm destination receipt',
    delivered: 'Buyer and licensed payment partner: settle directly',
    settled: 'Borderless ops: close the trade record',
    matching: 'Borderless ops: resume supplier matching after inspection failure',
    cancelled: 'Borderless ops: record closed trade',
  };
  opportunity.nextAction = req.body.nextAction || nextActions[opportunity.status];
  opportunity.events = opportunity.events || [];
  opportunity.events.push({ type: 'stage_changed', actor: 'Borderless ops', note: `${previousStatus} → ${opportunity.status}${reason ? `: ${reason}` : ''}`, at: new Date().toISOString() });
  if (opportunity.status === 'matching') {
    const rfq = rfqs.find((item) => item.id === opportunity.rfqId);
    if (rfq) {
      rfq.status = 'live';
      const acceptedQuote = rfq.quotes?.find((quote) => quote.id === opportunity.quoteId);
      if (acceptedQuote) acceptedQuote.status = 'quality_failed';
      rfq.events = rfq.events || [];
      rfq.events.push({ type: 'request_reopened', actor: 'Borderless ops', note: reason || 'Trade returned to matching.', at: new Date().toISOString() });
    }
  }
  persistData();
  res.json({ item: opportunity });
});

app.patch('/api/opportunities/:id/execution', (req, res) => {
  const opportunity = opportunities.find((item) => item.id === req.params.id);
  if (!opportunity) return res.status(404).json({ error: 'Opportunity not found.' });
  if (!Array.isArray(opportunity.services)) opportunity.services = createTradeServices();
  if (!Array.isArray(opportunity.milestones)) opportunity.milestones = createTradeMilestones();
  const serviceStatuses = ['not_requested', 'requested', 'quoted', 'accepted', 'delivered'];
  const milestoneStatuses = ['pending', 'in_progress', 'complete'];
  if (req.body?.qualityResult === 'failed' && (opportunity.qualityResult !== 'failed') && !String(req.body.qualityNote || '').trim()) {
    return res.status(400).json({ error: 'Add the inspection findings before returning the trade to matching.' });
  }
  if (req.body?.tradeFee !== undefined) {
    const parsedTradeFee = Number(req.body.tradeFee);
    if (Number.isFinite(parsedTradeFee) && parsedTradeFee >= 0) {
      opportunity.tradeFee = parsedTradeFee;
    }
  }
  if (Array.isArray(req.body?.services)) {
    for (const update of req.body.services) {
      const service = opportunity.services?.find((item) => item.name === update.name || item.type === update.type);
      if (!service || !serviceStatuses.includes(update.status)) return res.status(400).json({ error: 'Invalid trade service update.' });
      const previousStatus = service.status;
      service.status = update.status;
      if (update.partnerId) {
        const partner = partners.find((p) => p.id === update.partnerId);
        service.partnerId = partner ? partner.id : String(update.partnerId).trim();
        service.provider = partner ? partner.name : String(update.provider || '').trim();
      } else {
        service.partnerId = '';
        service.provider = String(update.provider || '').trim();
      }
      service.partnerQuote = String(update.partnerQuote || '').trim();
      service.feeEarned = String(update.feeEarned || '').trim();
      service.requestedBy = String(update.requestedBy || service.requestedBy || '').trim();
      if (previousStatus !== service.status) {
        opportunity.events = opportunity.events || [];
        opportunity.events.push({ type: 'service_updated', actor: 'Borderless ops', note: `${service.name}: ${previousStatus} → ${service.status}${service.provider ? ` with ${service.provider}` : ''}`, at: new Date().toISOString() });
      }
    }
  }
  if (Array.isArray(req.body?.milestones)) {
    for (const update of req.body.milestones) {
      const milestone = opportunity.milestones?.find((item) => item.id === update.id);
      if (!milestone || !milestoneStatuses.includes(update.status)) return res.status(400).json({ error: 'Invalid shipment milestone update.' });
      const previousStatus = milestone.status;
      milestone.status = update.status;
      milestone.updatedAt = 'Just now';
      if (previousStatus !== milestone.status) {
        opportunity.events = opportunity.events || [];
        opportunity.events.push({ type: 'milestone_updated', actor: 'Borderless ops', note: `${milestone.label}: ${previousStatus} → ${milestone.status}`, at: new Date().toISOString() });
      }
    }
  }
  if (req.body?.qualityResult && ['pending', 'passed', 'failed'].includes(req.body.qualityResult)) {
    const previousResult = opportunity.qualityResult || 'pending';
    opportunity.qualityResult = req.body.qualityResult;
    if (previousResult !== opportunity.qualityResult) {
      const note = String(req.body.qualityNote || '').trim();
      opportunity.events = opportunity.events || [];
      opportunity.events.push({ type: 'quality_result', actor: 'Borderless ops', note: `Inspection ${opportunity.qualityResult}${note ? `: ${note}` : ''}`, at: new Date().toISOString() });
      if (opportunity.qualityResult === 'failed') {
        opportunity.status = 'matching';
        opportunity.nextAction = 'Borderless ops: return to matching after failed inspection';
        const rfq = rfqs.find((item) => item.id === opportunity.rfqId);
        if (rfq) {
          rfq.status = 'live';
          const acceptedQuote = rfq.quotes?.find((quote) => quote.id === opportunity.quoteId);
          if (acceptedQuote) acceptedQuote.status = 'quality_failed';
          rfq.events = rfq.events || [];
          rfq.events.push({ type: 'request_reopened', actor: 'Borderless ops', note: note || 'Inspection failed; request returned to matching.', at: new Date().toISOString() });
        }
      }
    }
  }
  opportunity.updatedAt = 'Just now';
  persistData();
  res.json({ item: opportunity });
});

app.post('/api/opportunities/:id/messages', (req, res) => {
  const opportunity = opportunities.find((item) => item.id === req.params.id);
  const text = String(req.body?.text || '').trim();
  if (!opportunity) return res.status(404).json({ error: 'Opportunity not found.' });
  if (!text) return res.status(400).json({ error: 'Message text is required.' });
  const message = { id: `m${Date.now()}`, from: 'Borderless sourcing team', text, time: 'Just now' };
  opportunity.messages.push(message);
  opportunity.updatedAt = 'Just now';
  persistData();
  res.status(201).json({ item: message, opportunity });
});

app.get('/api/dashboard', (req, res) => {
  const verifiedSuppliers = businesses.filter((business) => business.role === 'supplier' && business.verificationStatus === 'verified').length;
  const publishedRequests = rfqs.filter((rfq) => rfq.role === 'buyer' && ['live', 'quotes_in', 'accepted'].includes(rfq.status));
  const quoteCount = publishedRequests.reduce((total, rfq) => total + (rfq.quotes || []).length, 0);
  const shippedOpportunities = opportunities.filter((opportunity) => ['in_transit', 'arrived', 'delivered', 'settled'].includes(opportunity.status));
  const tonnesShipped = shippedOpportunities.reduce((total, opportunity) => {
    const rfq = rfqs.find((item) => item.id === opportunity.rfqId);
    const quote = rfq?.quotes?.find((item) => item.id === opportunity.quoteId);
    return total + Number(quote?.qty || 0);
  }, 0);
  const acceptedServices = opportunities.reduce((total, opportunity) => total + (opportunity.services || []).filter((service) => ['accepted', 'delivered'].includes(service.status)).length, 0);

  const revenueSplit = { tradeFee: 0, logistics: 0, quality: 0, payment: 0 };
  let nonFounderCount = 0;
  const buyerTradeCounts = new Map();
  let acceptDurationDaysSum = 0;
  let acceptDurationCount = 0;

  opportunities.forEach((opp) => {
    revenueSplit.tradeFee += parseFeeNumber(opp.tradeFee);
    (opp.services || []).forEach((svc) => {
      if (['accepted', 'delivered', 'quoted'].includes(svc.status)) {
        const fee = parseFeeNumber(svc.feeEarned);
        if (svc.type === 'logistics') revenueSplit.logistics += fee;
        else if (svc.type === 'quality') revenueSplit.quality += fee;
        else if (svc.type === 'payment') revenueSplit.payment += fee;
      }
    });
    const supplier = businesses.find((b) => b.id === opp.supplierId);
    if (supplier && supplier.isFounderOwned !== true) nonFounderCount += 1;
    if (opp.buyerId) buyerTradeCounts.set(opp.buyerId, (buyerTradeCounts.get(opp.buyerId) || 0) + 1);
    const rfq = rfqs.find((r) => r.id === opp.rfqId);
    if (rfq?.createdAt && opp.acceptedAt) {
      const days = Math.max(0, (new Date(opp.acceptedAt).getTime() - new Date(rfq.createdAt).getTime()) / 86400000);
      if (Number.isFinite(days)) {
        acceptDurationDaysSum += days;
        acceptDurationCount += 1;
      }
    }
  });

  const totalRevenue = revenueSplit.tradeFee + revenueSplit.logistics + revenueSplit.quality + revenueSplit.payment;
  const revenuePerTrade = opportunities.length ? Math.round(totalRevenue / opportunities.length) : 0;
  const nonFounderSupplierShare = opportunities.length ? Math.round((nonFounderCount / opportunities.length) * 100) : 0;
  const avgDaysToAcceptQuote = acceptDurationCount ? (acceptDurationDaysSum / acceptDurationCount).toFixed(1) : '—';
  const repeatBuyers = Array.from(buyerTradeCounts.values()).filter((count) => count >= 2).length;

  // Resolve Buyer / Exporter workspace context
  const requestedRole = ['buyer', 'supplier'].includes(String(req.query.role || '')) ? String(req.query.role) : '';
  const requestedBizId = String(req.query.businessId || '').trim();
  const sessionUser = findUserFromRequest(req);

  let selectedCompany = requestedBizId ? businesses.find((b) => b.id === requestedBizId) : null;
  if (selectedCompany && requestedRole && selectedCompany.role !== requestedRole) {
    selectedCompany = null;
  }
  if (!selectedCompany && sessionUser?.companyId) {
    const sessionBiz = businesses.find((b) => b.id === sessionUser.companyId);
    if (sessionBiz && (!requestedRole || sessionBiz.role === requestedRole)) {
      selectedCompany = sessionBiz;
    }
  }
  if (!selectedCompany) {
    const targetRole = requestedRole || 'buyer';
    selectedCompany = businesses.find((b) => b.role === targetRole && b.verificationStatus === 'verified')
      || businesses.find((b) => b.role === targetRole)
      || businesses[0];
  }

  let workspace = null;
  if (selectedCompany) {
    const role = selectedCompany.role === 'buyer' ? 'buyer' : 'supplier';
    const checks = selectedCompany.verificationChecklist || {};
    const verificationPassed = Object.values(checks).filter((v) => v === true).length;
    const companyTrades = getTradesForBusiness(selectedCompany).map((opp) => {
      const doneSteps = (opp.milestones || []).filter((m) => m.status === 'completed').length;
      const totalSteps = (opp.milestones || []).length || 8;
      return {
        ...opp,
        doneSteps,
        totalSteps,
      };
    });
    const companyRfqs = getRfqsForBusiness(selectedCompany);
    const companyProducts = getProductsForBusiness(selectedCompany);

    if (role === 'buyer') {
      const openRequests = companyRfqs.filter((r) => !['closed', 'archived'].includes(r.status)).length;
      const quotesReceived = companyRfqs.reduce((sum, r) => sum + (r.quotes || []).length, 0);
      const tonnesCommitted = companyRfqs.reduce((sum, r) => sum + Number(r.qty || 0), 0);
      const buyerCategories = new Set((selectedCompany.categories || []).map((c) => c.toLowerCase()));
      const matchedIds = new Set();
      companyRfqs.forEach((r) => (r.assignedSuppliers || []).forEach((s) => matchedIds.add(s.businessId)));
      companyTrades.forEach((t) => { if (t.supplierId) matchedIds.add(t.supplierId); });

      const recommendedExporters = businesses
        .filter((b) => b.role === 'supplier' && b.verificationStatus === 'verified')
        .sort((a, b) => {
          const aScore = (matchedIds.has(a.id) ? 2 : 0) + ((a.categories || []).some((c) => buyerCategories.has(c.toLowerCase())) ? 1 : 0);
          const bScore = (matchedIds.has(b.id) ? 2 : 0) + ((b.categories || []).some((c) => buyerCategories.has(c.toLowerCase())) ? 1 : 0);
          return bScore - aScore;
        })
        .slice(0, 4);

      workspace = {
        role: 'buyer',
        company: selectedCompany,
        verificationProgress: { passed: verificationPassed, total: 5 },
        kpis: {
          openRequests,
          quotesReceived,
          activeTrades: companyTrades.length,
          tonnesCommitted,
        },
        rfqs: companyRfqs.map((r) => ({
          ...r,
          quoteCount: (r.quotes || []).length,
        })),
        trades: companyTrades,
        recommendedExporters,
      };
    } else {
      const myQuotes = [];
      companyRfqs.forEach((r) => {
        (r.quotes || []).forEach((q) => {
          if (q.supplierBusinessId === selectedCompany.id) myQuotes.push({ rfqId: r.id, ...q });
        });
      });
      const tonnesAllocated = companyTrades.reduce((sum, opp) => {
        const rfq = rfqs.find((item) => item.id === opp.rfqId);
        const quote = rfq?.quotes?.find((item) => item.id === opp.quoteId);
        return sum + Number(quote?.qty || rfq?.qty || 0);
      }, 0);

      workspace = {
        role: 'supplier',
        company: selectedCompany,
        verificationProgress: { passed: verificationPassed, total: 5 },
        kpis: {
          matchedRequests: companyRfqs.length,
          quotesSubmitted: myQuotes.length,
          activeOrders: companyTrades.length,
          tonnesAllocated,
          listedLots: companyProducts.length,
        },
        rfqs: companyRfqs.map((r) => {
          const myQuote = (r.quotes || []).find((q) => q.supplierBusinessId === selectedCompany.id) || null;
          return {
            ...r,
            quoteCount: (r.quotes || []).length,
            myQuote,
          };
        }),
        trades: companyTrades,
        products: companyProducts,
      };
    }
  }

  res.json({
    stats: {
      verifiedSuppliers,
      verifiedBuyerRequests: publishedRequests.length,
      quotesPerRequest: (quoteCount / Math.max(publishedRequests.length, 1)).toFixed(1),
      acceptedQuotes: opportunities.length,
      shippedTrades: shippedOpportunities.length,
      tonnesShipped,
      servicesPerTrade: (acceptedServices / Math.max(opportunities.length, 1)).toFixed(1),
      revenuePerTrade: `$${revenuePerTrade.toLocaleString()}`,
      totalRevenue,
      nonFounderSupplierShare: `${nonFounderSupplierShare}%`,
      avgDaysToAcceptQuote,
      repeatBuyers,
    },
    revenueSplit,
    opportunities: opportunities.slice(0, 3),
    latestProducts: marketplaceProducts.slice(0, 3),
    latestRfqs: rfqs.slice(0, 3),
    businesses: businesses.map((b) => ({
      id: b.id,
      name: b.name,
      role: b.role,
      country: b.country,
      verificationStatus: b.verificationStatus,
      categories: b.categories || [],
      markets: b.markets || [],
    })),
    workspace,
  });
});

app.get('/api/simulation/scenarios', (_req, res) => {
  res.json({ items: simulationScenarios });
});

app.post('/api/simulation/start', (req, res) => {
  res.status(201).json({ item: createSimulation(req.body?.scenarioId, req.body?.role) });
});

app.get('/api/simulation/:id', (req, res) => {
  const run = simulationRuns.get(req.params.id);
  if (!run) return res.status(404).json({ error: 'Simulation not found.' });
  res.json({ item: run, stages: simulationStages });
});

app.post('/api/simulation/:id/action', (req, res) => {
  const run = simulationRuns.get(req.params.id);
  if (!run) return res.status(404).json({ error: 'Simulation not found.' });
  if (run.status === 'complete') return res.status(400).json({ error: 'Simulation is already complete.' });
  const stage = simulationStages[run.stageIndex];
  const action = String(req.body?.action || 'advance');
  const scenario = run.scenario;
  const actions = {
    discover: { title: 'Requirement captured', detail: `${run.role === 'buyer' ? 'Buyer demand' : 'Exporter supply'} is structured and visible to the network.`, trust: 4, progress: 10 },
    verify: { title: 'Businesses verified', detail: `${scenario.buyer} and ${scenario.exporter} passed the simulated trust review.`, trust: 20, progress: 12 },
    match: { title: 'Counterparty matched', detail: `A relevant ${scenario.role === 'buyer' ? 'exporter' : 'buyer'} was found for ${scenario.product}.`, trust: 5, progress: 12 },
    transact: { title: 'Terms agreed', detail: `RFQ, quote, quantity, and delivery terms were aligned for ${scenario.quantity}.`, trust: 4, progress: 14 },
    finance: { title: 'Finance pathway identified', detail: 'A partner finance option is attached to the verified transaction for simulation.', trust: 2, progress: 10 },
    prepare: { title: 'Documents prepared', detail: 'Commercial invoice, origin evidence, and inspection requirements were added.', trust: 2, progress: 12 },
    move: { title: 'Movement coordinated', detail: `A simulated route is ready from ${scenario.origin} to ${scenario.destination}.`, trust: 1, progress: 12 },
    settle: { title: 'Settlement recorded', detail: 'Goods received and payment settled in the simulated transaction.', trust: 3, progress: 10 },
    learn: { title: 'Trade history updated', detail: 'Performance was captured so the next transaction can start with more confidence.', trust: 3, progress: 8 },
  };
  const result = actions[stage];
  run.events.push({ stage, title: result.title, detail: result.detail, actor: run.role === 'buyer' ? scenario.buyer : scenario.exporter, time: 'Just now' });
  run.trust = Math.min(100, run.trust + result.trust);
  run.progress = Math.min(100, run.progress + result.progress);
  if (stage === 'transact') run.quote = { amount: scenario.id === 'avocado' ? 'USD 18,750' : scenario.id === 'sesame' ? 'USD 29,600' : 'USD 24,000', status: 'accepted' };
  if (stage === 'prepare') run.documents.push('Commercial invoice', 'Certificate of origin', 'Inspection requirement');
  if (stage === 'move') run.milestones.push({ label: 'Origin pickup', status: 'complete' }, { label: 'In transit', status: 'active' }, { label: 'Destination delivery', status: 'next' });
  run.stageIndex += 1;
  if (run.stageIndex >= simulationStages.length) run.status = 'complete';
  res.json({ item: run, action });
});

app.post('/api/simulation/:id/message', (req, res) => {
  const run = simulationRuns.get(req.params.id);
  const text = String(req.body?.text || '').trim();
  if (!run) return res.status(404).json({ error: 'Simulation not found.' });
  if (!text) return res.status(400).json({ error: 'Message is required.' });
  const message = { text, actor: run.role === 'buyer' ? run.scenario.buyer : run.scenario.exporter, time: 'Just now' };
  run.messages.push(message);
  run.events.push({ stage: simulationStages[run.stageIndex], title: 'Message sent', detail: text, actor: message.actor, time: 'Just now' });
  res.status(201).json({ item: message, simulation: run });
});

app.get('/api/admin/overview', (_req, res) => {
  if (!requireLocalAdmin(_req, res)) return;
  const requestQueue = rfqs.filter((rfq) => ['under_review', 'awaiting_match', 'live', 'quotes_in'].includes(rfq.status)).map((rfq) => ({
    ...rfq,
    buyer: businesses.find((business) => business.id === rfq.buyerBusinessId),
    matchedSuppliers: (rfq.assignedSuppliers || []).map((assignment) => ({ ...assignment, business: businesses.find((business) => business.id === assignment.businessId) })),
  }));
  res.json({
    stats: {
      businesses: businesses.length,
      verified: businesses.filter((item) => item.role === 'supplier' && item.verificationStatus === 'verified').length,
      pending: verificationQueue.length,
      opportunities: opportunities.length,
      rfqs: requestQueue.length,
      underReview: requestQueue.filter((rfq) => rfq.status === 'under_review').length,
      awaitingMatch: requestQueue.filter((rfq) => rfq.status === 'awaiting_match').length,
    },
    requestQueue,
    verifiedSuppliers: businesses.filter((business) => business.role === 'supplier' && business.verificationStatus === 'verified'),
    verificationQueue: verificationQueue.map((entry) => ({ ...entry, business: businesses.find((business) => business.id === entry.businessId) })),
    researchQueue: researchRequests.filter((request) => ['researching', 'review'].includes(request.status)).map((request) => ({ ...request, requester: users.find((user) => user.id === request.userId) ? { name: users.find((user) => user.id === request.userId).name, email: users.find((user) => user.id === request.userId).email } : null })),
    introductionQueue: researchIntroductions.filter((item) => item.status === 'pending' || item.status === 'reviewing').map((item) => ({
      ...item,
      company: businesses.find((business) => business.id === item.businessId),
      requester: users.find((user) => user.id === item.userId) ? { name: users.find((user) => user.id === item.userId).name, email: users.find((user) => user.id === item.userId).email } : null,
    })),
    recentOpportunities: opportunities,
    quoteFreightRequests: serviceRequests.filter((sr) => sr.scope === 'rfq_quote').map((sr) => ({
      ...sr,
      supplier: businesses.find((b) => b.id === sr.supplierBusinessId) || null,
    })),
  });
});

app.post('/api/admin/verifications/:id', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const entryIndex = verificationQueue.findIndex((entry) => entry.id === req.params.id);
  if (entryIndex === -1) return res.status(404).json({ error: 'Verification request not found.' });
  const entry = verificationQueue[entryIndex];
  const business = businesses.find((item) => item.id === entry.businessId);
  const decision = req.body?.decision;
  if (!business || !['verified', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Invalid verification decision.' });
  const checklist = business.verificationChecklist || {};
  if (decision === 'verified' && !['cacRegistration', 'exportRegistration', 'warehouseVisit', 'references', 'documentsSeen'].every((key) => checklist[key] === true)) {
    return res.status(409).json({ error: 'Complete every company verification check before approving.' });
  }
  business.verificationStatus = decision;
  verificationQueue.splice(entryIndex, 1);
  persistData();
  res.json({ item: business });
});

app.patch('/api/admin/businesses/:id/verification-checklist', (req, res) => {
  if (!requireLocalAdmin(req, res)) return;
  const business = businesses.find((item) => item.id === req.params.id);
  const allowedChecks = ['cacRegistration', 'exportRegistration', 'warehouseVisit', 'references', 'documentsSeen'];
  const check = req.body?.check;
  if (!business) return res.status(404).json({ error: 'Company not found.' });
  if (!allowedChecks.includes(check) || typeof req.body?.complete !== 'boolean') return res.status(400).json({ error: 'Choose a valid company verification check.' });
  business.verificationChecklist = { cacRegistration: false, exportRegistration: false, warehouseVisit: false, references: false, documentsSeen: false, ...(business.verificationChecklist || {}) };
  business.verificationChecklist[check] = req.body.complete;
  persistData();
  res.json({ item: business });
});

// --- AI Trade Copilot & Notification Endpoints ---

function generateFallbackChatResponse(query, mode, context) {
  const q = String(query || '').toLowerCase();
  const cName = context?.commodity || context?.name || '';

  if (q.includes('counteroffer') || q.includes('negotiat') || q.includes('fob') || q.includes('cfr') || q.includes('cif') || q.includes('price')) {
    return `### Strategic Negotiation & Counteroffer Recommendation
**Context**: ${cName ? `Targeting ${cName}` : 'Cross-Border Agricultural Negotiation'}

1. **Price Position & Benchmark**:
   - Current FOB East African ports (Mombasa/Dar es Salaam) range between benchmark and +3.5% depending on dry matter ratio.
   - Recommended counteroffer formula: **Benchmark Price - 2.5%** for orders exceeding 2x MOQ (e.g. 40+ MT), or **Benchmark Price Net** with seller absorbing lab pre-shipment inspection (SGS/Bureau Veritas).

2. **Incoterms & Risk Allocation**:
   - For sea freight, prefer **FOB Origin Port** if you have direct container carrier agreements with Maersk or CMA CGM to control reefer telemetry.
   - If opting for **CFR Destination**, insist on milestone payment: **20% advance deposit**, **50% upon CAD (Cash Against Documents - Clean On-Board Bill of Lading + Phytosanitary Certificate)**, and **30% upon arrival lab verification**.

3. **Actionable Counteroffer Draft**:
   > *"We acknowledge receipt of your quotation for ${cName || 'the commodity'}. We propose firm acceptance at $${context?.targetPrice || '1,190'}/MT CFR, with 30-day shipment validity and third-party SGS inspection prior to container loading at port."*`;
  }

  if (q.includes('risk') || q.includes('cold') || q.includes('reefer') || q.includes('spoil') || q.includes('weather') || q.includes('delay')) {
    return `### Corridor & Transit Risk Assessment
**Corridor Focus**: East/West Africa → Europe & Gulf Ports

1. **Cold-Chain & Reefer Integrity**:
   - Critical Threshold: Maintain **+5.0°C to +5.5°C** continuous air delivery temperature (for avocado/fresh produce) with Controlled Atmosphere (CA) at 3-5% O2 and 4-6% CO2 to prevent premature ripening.
   - Requirement: Mandate dual data logger placement (one near reefer door, one deep inside mid-stowage pallet stack).

2. **Phytosanitary & Customs Clearance**:
   - Ensure KEBS (Kenya) or SENASA/TARI (Tanzania) certificates are pre-uploaded to the port digital clearance single-window 48h before vessel docking to bypass 3-5 day demurrage penalties.
   - Mandatory SGS aflatoxin and pesticide residue maximum limits (MRL) compliance sheet attached to the manifest.

3. **Risk Mitigation Score**: **Moderate (Risk Index: 28/100)**. Recommend all-risk Institute Cargo Clauses (A) marine insurance coverage with cold-chain breakdown endorsement.`;
  }

  if (q.includes('spec') || q.includes('grade') || q.includes('moisture') || q.includes('purity') || q.includes('quality')) {
    return `### Certified Commodity Specification Guide
**Standard Export Grades for African Agricultural Trade**:

- **Hass Avocado (Tanzania/Kenya)**:
  - Minimum dry matter content: **23.0%** (critical for uniform post-arrival ripening).
  - Oil content: **≥ 11.2%**. Grade A sizing: Count 14–22 (200g–300g per fruit).
  - Tolerance: Max 2% skin blemish, zero scale insects, pre-cooled to +5°C within 18 hours of harvest.

- **White Sesame Seed (Nigeria/Sudan/Tanzania)**:
  - Purity: **≥ 99.5% machine cleaned**.
  - Moisture content: **Max 6.0%**. Oil content: **≥ 50.0%**.
  - FFA (Free Fatty Acids): **Max 1.5%**. Aflatoxin: **< 4 ppb total**.

- **Raw Cashew Nuts (Benin/Ivory Coast)**:
  - Outturn: **48–52 lbs/bag**. Nut count: **180–200 nuts/kg**.
  - Moisture: **Max 8.5%**. Defective nuts: **< 8%**.`;
  }

  return `### Borderless Trade Advisory Response
**Role**: Operational Trade Copilot (${mode === 'fast' ? 'Fast Market Query' : mode === 'complex' ? 'Deep Audit' : 'General Advisory'})

Based on our live trade telemetry and market intelligence:
- Current African commodity export inquiry volume is trending **+18.5% WoW**, with strong Gulf and European buyer interest.
- Recommended immediate action: Validate supplier KEBS/SENASA registration, lock FOB pricing prior to mid-month reefer container repositioning, and activate real-time price alerts on your target commodities.

*Ask a follow-up question regarding specific Incoterms, counteroffer draft templates, or cold-chain logistics.*`;
}

// AI assistant disabled in lean V2 scope unless explicitly enabled via ENABLE_AI_COPILOT=true
app.post('/api/ai/chat', async (req, res) => {
  if (process.env.ENABLE_AI_COPILOT !== 'true') {
    return res.status(410).json({ error: 'AI assistant is hidden in Borderless V2.' });
  }
  const { messages = [], mode = 'general', context = {} } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Messages array is required.' });
  }

  const targetModel = mode === 'fast' ? 'gemini-3.5-flash-lite' : 'gemini-helium';

  const systemInstruction = `You are a Borderless trade advisor covering African cross-border agricultural corridors.
Your role:
- Explain FOB vs CFR/CIF Incoterms, specification matching, and licensed partner settlement (LC or CAD; Borderless never holds client funds).
- Offer technical advice on commodity specifications: Grade A Hass Avocado, 99.5% White Sesame, Raw Cashew W240, Yellow Maize, Fermented Cocoa, Coffee, Pulses.
- Analyze corridor risks: phytosanitary requirements, pre-shipment inspection labs, port turnaround, and logistics.
- Maintain a concise, factual, actionable tone.`;

  const client = getGeminiClient();
  if (!client) {
    return res.status(503).json({ error: 'Gemini API key is not set. Check Settings > Secrets.' });
  }

  const promptText = messages
    .map((msg) => `${msg.role === 'model' || msg.role === 'assistant' ? 'Advisor' : 'User'}: ${String(msg.content || msg.text || '')}`)
    .join('\n\n');

  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error('AI response timed out');
      err.status = 504;
      reject(err);
    }, 15000);
  });

  try {
    const callPromise = client.interactions.create({
      model: targetModel,
      input: promptText,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const interaction = await Promise.race([callPromise, timeoutPromise]);
    const replyText = interaction.output_text?.trim() || '';
    if (!replyText) {
      return res.status(502).json({ error: 'Model returned an empty response.' });
    }

    return res.json({
      reply: replyText,
      model: targetModel,
      mode,
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    return res.status(classified.status).json({ error: classified.message });
  } finally {
    clearTimeout(timerId);
  }
});

// Export Milestone Notifications Endpoint
const initialExportNotifications = [
  {
    id: 'notif-1',
    type: 'shipment_milestone',
    title: 'Phytosanitary Clearance Complete',
    description: '15 MT Hass Avocado (Lot #TZ-409) certified by KEBS at Port of Mombasa. Ready for vessel loading.',
    commodity: 'Hass Avocado',
    corridor: 'Mombasa → Rotterdam',
    timestamp: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
    read: false,
    severity: 'success',
    actionUrl: 'opportunities.html',
    actionLabel: 'View Container Log'
  },
  {
    id: 'notif-2',
    type: 'shipment_milestone',
    title: 'Cold-Chain Reefer Telemetry Normal',
    description: 'Container MSKU-88219 maintains +5.2°C en route to Rotterdam. Controlled atmosphere levels: O2 4.1%, CO2 4.8%.',
    commodity: 'Hass Avocado',
    corridor: 'East Africa → Europe',
    timestamp: new Date(Date.now() - 1000 * 60 * 55).toISOString(),
    read: false,
    severity: 'info',
    actionUrl: 'opportunities.html',
    actionLabel: 'Inspect Telemetry'
  },
  {
    id: 'notif-3',
    type: 'shipment_milestone',
    title: 'Customs Bill of Lading Released',
    description: 'Export lot #NG-881 (White Sesame 40 MT) cleared Lagos customs. Clean On-Board B/L issued.',
    commodity: 'White Sesame',
    corridor: 'Lagos → Jebel Ali',
    timestamp: new Date(Date.now() - 1000 * 60 * 140).toISOString(),
    read: true,
    severity: 'success',
    actionUrl: 'rfqs.html',
    actionLabel: 'View Documents'
  },
  {
    id: 'notif-4',
    type: 'rfq_deal',
    title: 'New Urgent Buyer Tender Matching Your Inventory',
    description: 'FreshHarvest Buyer Group requested 60 MT Yellow Maize CFR Mombasa with immediate 10-day settlement.',
    commodity: 'Yellow Maize',
    corridor: 'Rift Valley → Mombasa',
    timestamp: new Date(Date.now() - 1000 * 60 * 240).toISOString(),
    read: true,
    severity: 'urgent',
    actionUrl: 'rfqs.html',
    actionLabel: 'Submit Quote'
  }
];

function buildRealTradeNotifications() {
  const feed = [];

  for (const opp of opportunities) {
    const buyer = businesses.find((b) => b.id === opp.buyerBusinessId);
    const supplier = businesses.find((b) => b.id === opp.supplierBusinessId);
    const phone = supplier?.phone || buyer?.phone || '';
    const events = Array.isArray(opp.events) ? opp.events : [];
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      const note = String(ev.note || ev.type || 'Trade updated');
      const isAlert = ev.type === 'inspection_failed' || /fail|cancel|matching|return/i.test(note);
      const isService = String(ev.type || '').includes('service');
      const msg = `Borderless update (${opp.id.toUpperCase()}): ${opp.title} — ${note}`;
      feed.push({
        id: `opp-${opp.id}-${i}-${ev.type || 'ev'}`,
        type: isService ? 'service_update' : isAlert ? 'inspection_gate' : 'stage_update',
        title: `${ev.actor || 'Borderless'} · ${opp.title}`,
        description: note,
        commodity: opp.rfq?.title || opp.title,
        corridor: opp.rfq?.locationLabel || 'Active trade',
        timestamp: ev.at || new Date().toISOString(),
        read: false,
        severity: isAlert ? 'urgent' : ev.type === 'quote_accepted' ? 'success' : 'info',
        actionUrl: `opportunities.html?trade=${encodeURIComponent(opp.id)}`,
        actionLabel: 'Open trade',
        whatsappUrl: buildSafeWhatsAppUrl(phone, msg),
      });
    }
    if (!events.length) {
      const stageLabel = opp.stageLabel || opp.stage || opp.status || 'In progress';
      const msg = `Borderless trade (${opp.id.toUpperCase()}): ${opp.title} — ${stageLabel}`;
      feed.push({
        id: `opp-${opp.id}-state-${opp.stage || opp.status || 'open'}`,
        type: 'stage_update',
        title: `Active trade · ${opp.title}`,
        description: `Current stage: ${stageLabel}`,
        commodity: opp.rfq?.title || opp.title,
        corridor: opp.rfq?.locationLabel || 'Active trade',
        timestamp: opp.updatedAt || opp.createdAt || new Date().toISOString(),
        read: false,
        severity: 'info',
        actionUrl: `opportunities.html?trade=${encodeURIComponent(opp.id)}`,
        actionLabel: 'Open trade',
        whatsappUrl: buildSafeWhatsAppUrl(phone, msg),
      });
    }
  }

  for (const rfq of rfqs) {
    const buyer = businesses.find((b) => b.id === rfq.buyerBusinessId);
    const events = Array.isArray(rfq.events) ? rfq.events : [];
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      const note = String(ev.note || ev.type || 'Request updated');
      const isService = String(ev.type || '').includes('freight_estimate');
      const msg = `Borderless request (${rfq.id}): ${rfq.title} — ${note}`;
      feed.push({
        id: `rfq-${rfq.id}-${i}-${ev.type || 'ev'}`,
        type: isService ? 'service_update' : 'rfq_activity',
        title: `${ev.actor || 'Borderless'} · ${rfq.title}`,
        description: note,
        commodity: rfq.title,
        corridor: rfq.locationLabel || `${rfq.origin || ''} → ${rfq.destination || ''}`,
        timestamp: ev.at || new Date().toISOString(),
        read: false,
        severity: ev.type === 'suppliers_matched' || ev.type === 'quote_received' ? 'success' : isService ? 'urgent' : 'info',
        actionUrl: 'rfqs.html',
        actionLabel: 'View request',
        whatsappUrl: buildSafeWhatsAppUrl(buyer?.phone || '', msg),
      });
    }
    if (!events.length) {
      const matchedCount = Array.isArray(rfq.assignedSuppliers) ? rfq.assignedSuppliers.length : 0;
      const quoteCount = Array.isArray(rfq.quotes) ? rfq.quotes.length : 0;
      const summary = quoteCount
        ? `${quoteCount} exporter quote${quoteCount === 1 ? '' : 's'} ready to compare`
        : matchedCount
          ? `Matched to ${matchedCount} verified exporter${matchedCount === 1 ? '' : 's'} · awaiting quotes`
          : `Request status: ${String(rfq.status || 'under review').replace(/_/g, ' ')}`;
      const msg = `Borderless request (${rfq.id}): ${rfq.title} — ${summary}`;
      feed.push({
        id: `rfq-${rfq.id}-snapshot-${rfq.status || 'live'}-${matchedCount}-${quoteCount}`,
        type: 'rfq_activity',
        title: `${rfq.buyerName || 'Buyer request'} · ${rfq.title}`,
        description: summary,
        commodity: rfq.title,
        corridor: rfq.locationLabel || `${rfq.origin || ''} → ${rfq.destination || ''}`,
        timestamp: rfq.updatedAt || rfq.createdAt || new Date().toISOString(),
        read: false,
        severity: quoteCount ? 'success' : 'info',
        actionUrl: 'rfqs.html',
        actionLabel: 'View request',
        whatsappUrl: buildSafeWhatsAppUrl(buyer?.phone || '', msg),
      });
    }
  }

  for (const sr of serviceRequests) {
    if (sr.scope !== 'rfq_quote') continue;
    const msg = `Borderless freight estimate (${sr.rfqTitle || sr.rfqId}): ${sr.pickupLocation} → ${sr.destinationPort} — ${sr.partnerQuote || 'Requested'}`;
    feed.push({
      id: `sr-${sr.id}-${sr.status}`,
      type: 'service_update',
      title: `Freight estimate · ${sr.supplierName}`,
      description: sr.partnerQuote
        ? `${sr.pickupLocation} → ${sr.destinationPort}: ${sr.partnerQuote}`
        : `${sr.pickupLocation} → ${sr.destinationPort} (${sr.incoterm || 'CIF'}) awaiting forwarder quote`,
      commodity: sr.rfqTitle || 'Logistics',
      corridor: `${sr.pickupLocation || ''} → ${sr.destinationPort || ''}`,
      timestamp: sr.updatedAt || sr.requestedAt || new Date().toISOString(),
      read: false,
      severity: sr.status === 'quoted' ? 'success' : 'info',
      actionUrl: 'rfqs.html',
      actionLabel: 'Open quotes',
      whatsappUrl: buildSafeWhatsAppUrl(sr.supplierPhone || '', msg),
    });
  }

  return feed
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 40);
}

app.get('/api/notifications/export-milestones', (_req, res) => {
  res.json({ items: buildRealTradeNotifications() });
});

app.get('/api/notifications/events', (_req, res) => {
  res.json({ items: buildRealTradeNotifications() });
});

// Simulated price fluctuations are disabled in V2 (real trade events only).
app.post('/api/marketplace/fluctuate', (_req, res) => {
  res.status(410).json({ error: 'Simulated price shifts are disabled in V2. Live trade events appear in the header bell.' });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Borderless server listening on http://0.0.0.0:${PORT}`);
});
