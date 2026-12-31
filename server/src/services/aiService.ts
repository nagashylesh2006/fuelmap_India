import { env } from '../config/env.js';
import { getDb } from '../db/connection.js';
import { newId } from '../utils/crypto.js';
import { listStations, type HydratedStation } from './stationService.js';
import { calculateEstimatedRangeKm, findReachableStations, getLevelStatus } from './reachabilityService.js';
import { resolvePlaceCoords } from './geoService.js';
import type { AuthUser } from '../middleware/auth.js';

export interface AiActionProposal {
  type: 'create_support_ticket' | 'create_emergency_request';
  label: string;
  payload: Record<string, unknown>;
}

export interface AiResponseResult {
  conversationId: string;
  reply: string;
  providerUsed: string;
  modelUsed: string;
  stations: HydratedStation[];
  toolsInvoked: string[];
  sources: string[];
  pendingAction: AiActionProposal | null;
}

const LANG_GREETINGS: Record<string, { emergency: string; rangeLabel: string; stationLabel: string; note: string }> = {
  en: {
    emergency: 'Stay calm. Here are the safest verified options based on your vehicle range:',
    rangeLabel: 'Estimated remaining range',
    stationLabel: 'Compatible stations found',
    note: 'Demo/reported data — verify live availability before departure.',
  },
  ta: {
    emergency: 'அமைதியாக இருங்கள். உங்கள் வாகன வரம்பிற்குள் உள்ள பாதுகாப்பான நிலையங்கள்:',
    rangeLabel: 'மதிப்பிடப்பட்ட மீதமுள்ள தூரம்',
    stationLabel: 'பொருத்தமான நிலையங்கள்',
    note: 'மாதிரி/அறிவிக்கப்பட்ட தரவு — புறப்படுவதற்கு முன் நேரடி நிலையை சரிபார்க்கவும்.',
  },
  hi: {
    emergency: 'शांत रहें। आपकी गाड़ी की रेंज के अनुसार सबसे सुरक्षित उपलब्ध विकल्प:',
    rangeLabel: 'अनुमानित शेष रेंज',
    stationLabel: 'उपयुक्त स्टेशन मिले',
    note: 'डेमो/रिपोर्ट किया गया डेटा — निकलने से पहले उपलब्धता जांच लें।',
  },
  te: {
    emergency: 'శాంతంగా ఉండండి. మీ వాహన రేంజ్‌లో సురక్షితమైన స్టేషన్లు:',
    rangeLabel: 'అంచనా మిగిలిన దూరం',
    stationLabel: 'అనుకూల స్టేషన్లు',
    note: 'డెమో/నివేదించిన డేటా — బయలుదేరే ముందు స్థితిని సరిచూసుకోండి.',
  },
  kn: {
    emergency: 'ಶಾಂತವಾಗಿರಿ. ನಿಮ್ಮ ವಾಹನ ವ್ಯಾಪ್ತಿಯಲ್ಲಿರುವ ಸುರಕ್ಷಿತ ನಿಲ್ದಾಣಗಳು:',
    rangeLabel: 'ಅಂದಾಜು ಉಳಿದ ವ್ಯಾಪ್ತಿ',
    stationLabel: 'ಸೂಕ್ತ ನಿಲ್ದಾಣಗಳು',
    note: 'ಡೆಮೊ/ವರದಿಯಾದ ಡೇಟಾ — ಹೊರಡುವ ಮೊದಲು ಲಭ್ಯತೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.',
  },
  ml: {
    emergency: 'ശാന്തമായിരിക്കുക. നിങ്ങളുടെ വാഹന പരിധിയിലുള്ള സുരക്ഷിത സ്റ്റേഷനുകൾ:',
    rangeLabel: 'കണക്കാക്കിയ ബാക്കി ദൂരം',
    stationLabel: 'അനുയോജ്യമായ സ്റ്റേഷനുകൾ',
    note: 'ഡെമോ/റിപ്പോർട്ട് ചെയ്ത വിവരം — യാത്രയ്ക്ക് മുമ്പ് സ്ഥിതി ഉറപ്പാക്കുക.',
  },
  bn: {
    emergency: 'শান্ত থাকুন। আপনার গাড়ির রেঞ্জের মধ্যে নিরাপদ বিকল্পগুলো হলো:',
    rangeLabel: 'আনুমানিক অবশিষ্ট রেঞ্জ',
    stationLabel: 'উপযুক্ত স্টেশন পাওয়া গেছে',
    note: 'ডেমো/রিপোর্ট করা তথ্য — যাত্রার আগে প্রাপ্যতা যাচাই করুন।',
  },
  mr: {
    emergency: 'शांत राहा. तुमच्या वाहनाच्या रेंजमधील सुरक्षित पर्याय:',
    rangeLabel: 'अंदाजित उर्वरित रेंज',
    stationLabel: 'सुसंगत स्टेशन्स सापडली',
    note: 'डेमो/नोंदवलेला डेटा — निघण्यापूर्वी उपलब्धता तपासा.',
  },
};

function getUserVehicle(userId: string, vehicleId?: string) {
  const db = getDb();
  if (vehicleId) {
    const v = db
      .prepare('SELECT * FROM vehicles WHERE id = ? AND owner_user_id = ?')
      .get(vehicleId, userId) as Record<string, unknown> | undefined;
    if (v) return v;
  }
  return db
    .prepare('SELECT * FROM vehicles WHERE owner_user_id = ? ORDER BY created_at ASC LIMIT 1')
    .get(userId) as Record<string, unknown> | undefined;
}

function detectFuelType(msg: string, fallback?: string): string | undefined {
  const m = msg.toLowerCase();
  if (/\b(ev|electric|charg|ccs2|battery|மின்சார|इलेक्ट्रिक|बैटरी)\b/.test(m)) return 'ev';
  if (/\b(hydrogen|h2|fuel cell|हाइड्रोजन)\b/.test(m)) return 'hydrogen';
  if (/\b(cng|gas|सीएनजी)\b/.test(m)) return 'cng';
  if (/\b(diesel|डीज़ल|डीजल|டீசல்)\b/.test(m)) return 'diesel';
  if (/\b(petrol|gasoline|पेट्रोल|பெட்ரோல்)\b/.test(m)) return 'petrol';
  return fallback;
}

function formatStationLine(s: HydratedStation, fuelType?: string): string {
  const ft = fuelType || s.categories[0];
  const priceObj = ft ? s.prices[ft] : undefined;
  const priceTxt = priceObj ? `₹${priceObj.priceInr}/${priceObj.unit}` : 'price unverified';
  const distTxt = typeof s.roadDistanceKm === 'number' ? `${s.roadDistanceKm} km road` : s.city;
  return `• **${s.name}** (${s.city}) — ${distTxt} · ${s.availabilityStatus.toUpperCase()} · ${priceTxt} · [${s.verificationStatus.replace('_', ' ')}]`;
}

export async function handleAiChat(params: {
  user: AuthUser;
  message: string;
  conversationId?: string;
  vehicleId?: string;
  lat?: number;
  lng?: number;
  language?: string;
  portal?: string;
}): Promise<AiResponseResult> {
  const db = getDb();
  const startedAt = Date.now();
  const lang = params.language && LANG_GREETINGS[params.language] ? params.language : 'en';
  const t = LANG_GREETINGS[lang];
  const portal = params.portal || 'user';

  let convId = params.conversationId;
  if (!convId) {
    convId = newId();
    db.prepare(
      'INSERT INTO ai_conversations (id, user_id, portal, language, title) VALUES (?, ?, ?, ?, ?)'
    ).run(convId, params.user.id, portal, lang, params.message.slice(0, 60));
  }

  db.prepare(
    'INSERT INTO ai_messages (id, conversation_id, role, content) VALUES (?, ?, ?, ?)'
  ).run(newId(), convId, 'user', params.message);

  // Gather authenticated context only
  const vehicle = getUserVehicle(params.user.id, params.vehicleId);
  const profile = db
    .prepare('SELECT default_lat, default_lng, default_city FROM user_profiles WHERE user_id = ?')
    .get(params.user.id) as { default_lat: number | null; default_lng: number | null; default_city: string | null } | undefined;

  const userLat = params.lat ?? profile?.default_lat ?? 12.9716;
  const userLng = params.lng ?? profile?.default_lng ?? 77.5946;
  const msgLower = params.message.toLowerCase();

  const toolsInvoked: string[] = [];
  const sources: string[] = [];
  let stations: HydratedStation[] = [];
  let pendingAction: AiActionProposal | null = null;
  const lines: string[] = [];

  // Override city if user mentions one
  const place = resolvePlaceCoords(params.message);
  const searchLat = place ? place.lat : userLat;
  const searchLng = place ? place.lng : userLng;

  const vFuel = vehicle ? String(vehicle.fuel_type) : undefined;
  const targetFuel = detectFuelType(params.message, vFuel);

  // Emergency query handling
  const isEmergency = /(?:^|\s)([0-9]|10)\s*%|battery is at\s*\d+|fuel is at\s*\d+|\b(emergency|stranded|critical|help|out of fuel|அவசர|आपातकाल)\b/.test(msgLower);
  if (isEmergency) {
    toolsInvoked.push('find_reachable_stations', 'emergency_protocol');
    lines.push(t.emergency);
    if (vehicle) {
      const pctMatch = msgLower.match(/(\d{1,2})\s*%/);
      const pct = pctMatch ? Number(pctMatch[1]) : Number(vehicle.current_level_pct);
      const vInput = {
        fuelType: targetFuel || String(vehicle.fuel_type),
        capacity: Number(vehicle.tank_or_battery_capacity),
        capacityUnit: String(vehicle.capacity_unit),
        avgEfficiency: Number(vehicle.avg_efficiency),
        currentLevelPct: pct,
        preferredConnector: (vehicle.preferred_ev_connector as string | null) || null,
      };
      const reach = findReachableStations(vInput, searchLat, searchLng, params.user.id);
      lines.push(`${t.rangeLabel} (${vehicle.manufacturer} ${vehicle.model} at ${pct}%): **~${reach.estimatedRangeKm} km** (safe buffer: ${reach.safeRangeKm} km).`);
      stations = reach.recommended.length > 0 ? reach.recommended : reach.reachable;
      if (stations.length > 0) {
        lines.push(...stations.slice(0, 4).map((s) => formatStationLine(s, vInput.fuelType)));
      } else {
        lines.push('No verified compatible station is confirmed within your safe remaining range. Move safely to the shoulder, reduce AC/speed, and consider creating an assistance request below.');
      }
      pendingAction = {
        type: 'create_emergency_request',
        label: 'Confirm Emergency Assistance Request',
        payload: {
          vehicleId: vehicle.id,
          fuelType: vInput.fuelType,
          levelPct: pct,
          estimatedRangeKm: reach.estimatedRangeKm,
          lat: searchLat,
          lng: searchLng,
          recommendedStationId: stations[0]?.id || null,
        },
      };
      sources.push('Vehicle Profile', 'Verified Station Index', 'Road Distance Fallback/OSRM');
    }
  }
  // Support ticket intent (requires confirmation)
  else if (/\b(ticket|complaint|support|report issue|wrong price|escalate)\b/.test(msgLower)) {
    toolsInvoked.push('draft_support_ticket');
    lines.push('I have prepared a support ticket draft for your review. Please confirm below before submitting.');
    pendingAction = {
      type: 'create_support_ticket',
      label: 'Submit Support Ticket',
      payload: {
        category: 'data_accuracy',
        priority: 'medium',
        subject: `Assistant report: ${params.message.slice(0, 60)}`,
        description: params.message,
      },
    };
    sources.push('CRM Ticket Intake');
  }
  // Expense / history query
  else if (/\b(expense|spent|spending|history|consumption|monthly|bill|cost summary)\b/.test(msgLower)) {
    toolsInvoked.push('get_fuel_history');
    const expRows = db
      .prepare(
        `SELECT expense_month, SUM(amount_inr) as total, COUNT(*) as fills
         FROM fuel_expenses WHERE user_id = ?
         GROUP BY expense_month ORDER BY expense_month DESC LIMIT 3`
      )
      .all(params.user.id) as { expense_month: string; total: number; fills: number }[];
    if (expRows.length === 0) {
      lines.push('No refueling or charging expenses are logged on your account yet. Add one under Fuel History to unlock trend insights.');
    } else {
      lines.push('Your recent fuel/charging expenditure summary:');
      for (const r of expRows) {
        lines.push(`• **${r.expense_month}**: ₹${Math.round(r.total).toLocaleString('en-IN')} across ${r.fills} records`);
      }
      lines.push('Note: Values reflect logged manual/recorded transactions only.');
    }
    sources.push('User Fuel Expense Ledger');
  }
  // Range query
  else if (/\b(how far|range|remaining|travel|distance|mileage|வரம்பு|रेंज)\b/.test(msgLower) && vehicle) {
    toolsInvoked.push('calculate_range');
    const est = calculateEstimatedRangeKm({
      fuelType: String(vehicle.fuel_type),
      capacity: Number(vehicle.tank_or_battery_capacity),
      capacityUnit: String(vehicle.capacity_unit),
      avgEfficiency: Number(vehicle.avg_efficiency),
      currentLevelPct: Number(vehicle.current_level_pct),
    });
    const status = getLevelStatus(Number(vehicle.current_level_pct));
    lines.push(
      `Your **${vehicle.manufacturer} ${vehicle.model}** (${String(vehicle.fuel_type).toUpperCase()}) is at **${vehicle.current_level_pct}%** (${status.label}, source: \`${vehicle.last_reading_source}\`).`,
      `${t.rangeLabel}: **~${est} km** (safe reserve range: ~${Math.round(est * 0.85)} km).`,
      'Range estimates are approximate and depend on driving style, traffic, AC load, and road gradient.'
    );
    sources.push('Authenticated Vehicle Record');
  }
  // Default: station discovery / cheapest / open now / route hint
  else {
    toolsInvoked.push('search_stations');
    const wantCheaper = /\b(cheap|cheaper|lowest|price|affordable|cost)\b/.test(msgLower);
    const wantOpen = /\b(open now|24|night|hours)\b/.test(msgLower);
    const found = listStations({
      categories: targetFuel ? [targetFuel] : undefined,
      open24x7: wantOpen ? true : undefined,
      lat: searchLat,
      lng: searchLng,
      userId: params.user.id,
    });
    const sorted = wantCheaper
      ? [...found].sort((a, b) => {
          const ap = targetFuel ? a.prices[targetFuel]?.priceInr ?? 9999 : 9999;
          const bp = targetFuel ? b.prices[targetFuel]?.priceInr ?? 9999 : 9999;
          return ap - bp;
        })
      : found;
    stations = sorted.slice(0, 5);

    if (stations.length === 0) {
      lines.push(`No compatible ${targetFuel?.toUpperCase() || ''} stations were found for your query. Try expanding your radius or switching fuel filters.`);
    } else {
      const scopeLabel = place ? `near ${place.name}` : 'near your active location';
      lines.push(`${t.stationLabel} (${targetFuel ? targetFuel.toUpperCase() : 'all fuels'} ${scopeLabel}${wantCheaper ? ', sorted by lowest recorded price' : ''}):`);
      lines.push(...stations.map((s) => formatStationLine(s, targetFuel)));
      if (vehicle && !place) {
        const est = calculateEstimatedRangeKm({
          fuelType: String(vehicle.fuel_type),
          capacity: Number(vehicle.tank_or_battery_capacity),
          capacityUnit: String(vehicle.capacity_unit),
          avgEfficiency: Number(vehicle.avg_efficiency),
          currentLevelPct: Number(vehicle.current_level_pct),
        });
        lines.push(`Active vehicle: **${vehicle.manufacturer} ${vehicle.model}** (~${est} km est. range).`);
      }
    }
    sources.push('FUELMAP Station Index (Demo Snapshot)', 'Freshness Scoring Engine');
  }

  lines.push(`\n_${t.note}_`);
  let reply = lines.join('\n');
  let providerUsed = 'local_tools';
  let modelUsed = 'fuelmap-tool-engine-v1';

  // Optional external LLM rewrite grounded STRICTLY on tool output when configured
  const activeSettings = db.prepare('SELECT active_provider, active_model, system_prompt FROM ai_settings WHERE id = ?').get('default') as
    | { active_provider: string; active_model: string; system_prompt: string }
    | undefined;

  const chosenProvider = activeSettings?.active_provider || env.aiProvider;
  if (chosenProvider === 'openai' && env.openaiApiKey) {
    try {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: env.openaiModel,
          messages: [
            { role: 'system', content: `${activeSettings?.system_prompt || ''} Respond concisely in language code "${lang}". Use ONLY the verified tool facts provided.` },
            { role: 'user', content: `User query: ${params.message}\n\nVerified tool data:\n${reply}` },
          ],
          temperature: 0.2,
        }),
      });
      if (r.ok) {
        const data = (await r.json()) as { choices?: { message?: { content?: string } }[] };
        const txt = data.choices?.[0]?.message?.content?.trim();
        if (txt) {
          reply = txt;
          providerUsed = 'openai';
          modelUsed = env.openaiModel;
        }
      }
    } catch {
      // Fall back to deterministic tool response
    }
  } else if (chosenProvider === 'gemini' && env.geminiApiKey) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `${activeSettings?.system_prompt || ''}\nRespond in language code "${lang}" using ONLY these tool facts:\n${reply}\n\nUser query: ${params.message}`,
                  },
                ],
              },
            ],
          }),
        }
      );
      if (r.ok) {
        const data = (await r.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const txt = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (txt) {
          reply = txt;
          providerUsed = 'gemini';
          modelUsed = env.geminiModel;
        }
      }
    } catch {
      // Fall back to deterministic tool response
    }
  }

  db.prepare(
    `INSERT INTO ai_messages (id, conversation_id, role, content, tool_calls_json, sources_json)
     VALUES (?, ?, 'assistant', ?, ?, ?)`
  ).run(newId(), convId, reply, JSON.stringify(toolsInvoked), JSON.stringify(sources));

  db.prepare('UPDATE ai_conversations SET updated_at = datetime(\'now\'), language = ? WHERE id = ?').run(lang, convId);
  db.prepare(
    `INSERT INTO ai_usage_records (id, user_id, provider, model, prompt_tokens, completion_tokens, latency_ms, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'ok')`
  ).run(
    newId(),
    params.user.id,
    providerUsed,
    modelUsed,
    Math.ceil(params.message.length / 4),
    Math.ceil(reply.length / 4),
    Date.now() - startedAt
  );

  return {
    conversationId: convId,
    reply,
    providerUsed,
    modelUsed,
    stations,
    toolsInvoked,
    sources,
    pendingAction,
  };
}
