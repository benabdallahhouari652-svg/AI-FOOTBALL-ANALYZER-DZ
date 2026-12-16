/**
 * Stage 5: Grounded match assistant.
 *
 * Answers are produced ONLY from documented analysis outputs (tracking results,
 * persisted reports, roster) for the job's time window. A local deterministic
 * engine answers by default; an optional OpenAI-compatible endpoint can be
 * configured via env, and it receives the same restricted context with strict
 * instructions to cite evidence and refuse when data is insufficient.
 */

import type {
  AnalysisReportPayload,
  AssistantCitation,
  AssistantResponse,
  MatchRecord,
  PlayerRecord,
  TrackingResultRecord,
} from "./types";

export interface AssistantContext {
  match: MatchRecord;
  windowLabel: string;
  analysisTypeLabel: string;
  tracking: TrackingResultRecord | null;
  report: AnalysisReportPayload | null;
  players: PlayerRecord[];
}

const SUGGESTIONS = [
  "ما نسبة القرب من الكرة للفريق المختار؟",
  "كم لاعباً تم تصنيفهم؟",
  "ما أهم ملاحظات التقرير؟",
  "من أقرب لاعب للكرة؟",
  "ما قراءات أرقام القمصان ودرجات ثقتها؟",
  "ما التوصيات المستندة إلى البيانات؟",
];

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function normalize(q: string): string {
  return q
    .replace(/[إأآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[؟?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function includesAny(haystack: string, needles: string[]): boolean {
  return needles.some((n) => haystack.includes(n));
}

function metricValue(report: AnalysisReportPayload, labelPart: string): string | null {
  const m = report.metrics.find((x) => x.label.includes(labelPart));
  return m ? m.value : null;
}

/** Deterministic local QA over the provided evidence. Never invents numbers. */
export function answerLocally(question: string, ctx: AssistantContext): AssistantResponse {
  const q = normalize(question);
  const { tracking, report, match } = ctx;
  const citations: AssistantCitation[] = [];

  if (!tracking && !report) {
    return {
      answer:
        "لا توجد نتائج معالجة موثّقة لهذه المباراة بعد. شغّل الكشف والتتبع (المرحلة 2) أولاً، ثم ولّد التقرير — كل إجاباتي مبنية حصراً على تلك المخرجات.",
      citations: [],
      source: "local",
      insufficientData: true,
    };
  }

  // 1) Possession / ball proximity
  if (includesAny(q, ["استحواذ", "الكره", "قريب من الكره", "حصه", "نسبة الكره"])) {
    const value = report ? metricValue(report, "مؤشر القرب") : null;
    if (value) {
      const m = report!.metrics.find((x) => x.label.includes("مؤشر القرب"));
      if (m?.hint) citations.push({ label: m.hint });
      return {
        answer: `مؤشر القرب من الكرة (استحواذ تقريبي، ليس رسمياً): ${value}. يُحتسب من لحظات رصد الكرة داخل النطاق ${ctx.windowLabel} فقط، ولا يمثل نسب الاستحواذ الحقيقية بدون تتبع تمريرات.`,
        citations,
        source: "local",
      };
    }
    if (tracking && tracking.ballDetectionsCount > 0) {
      return {
        answer: `رصدت المعالجة ${tracking.ballDetectionsCount} لحظة فيها الكرة (${Math.round(tracking.ballDetectionRate * 100)}% من الإطارات) داخل النطاق ${ctx.windowLabel}. ولّد التقرير أولاً لحساب مؤشر القرب من الكرة لكل فريق.`,
        citations: [{ label: `رصد الكرة: ${tracking.ballDetectionsCount} إطارات` }],
        source: "local",
      };
    }
    return {
      answer: "رصيد لحظات الكرة داخل هذا النطاق غير كافٍ لحساب أي نسبة استحواذ — والأرقام غير المتوفرة لا تُخترع.",
      citations: [],
      source: "local",
      insufficientData: true,
    };
  }

  // 2) Player counts / classification
  if (includesAny(q, ["عدد اللاعبين", "كم لاعب", "تصنيف الفريق", "الفريقين", "غير مؤكد"])) {
    if (!tracking) {
      return insufficient("نتائج التتبع غير متاحة لهذه المهمة.");
    }
    return {
      answer: `صنّفت المعالجة ${tracking.totalPlayerTracks} مساراً: ${tracking.teamOneTracks} للفريق الأول «${match.teamOneName}» و${tracking.teamTwoTracks} للفريق الثاني «${match.teamTwoName}»، و${tracking.uncertainTracks} حالة غير مؤكدة (قد تشمل الحكام) — تُصحَّح يدوياً في لوحة المرحلة 3.`,
      citations: [{ label: `${tracking.framesProcessed} إطاراً معالَجاً (${tracking.trackerEngine})` }],
      source: "local",
    };
  }

  // 3) OCR / jersey numbers
  if (includesAny(q, ["رقم القميص", "اقره", "قراءه", "ocr", "ارقام"])) {
    if (!tracking) return insufficient("نتائج التتبع غير متاحة.");
    const reads = tracking.tracks.filter((t) => t.jerseyOcr?.state === "read");
    const uncertain = tracking.tracks.filter((t) => t.jerseyOcr?.state === "uncertain");
    const engine = tracking.ocrEngine || "غير معروف";
    if (reads.length === 0 && uncertain.length === 0) {
      return {
        answer: `محرك OCR الحالي (${engine}) لم يقرأ أي رقم قميص بثقة كافية في هذا النطاق. لا يُعرض رقم غير مؤكد كحقيقة — صحح الأرقام يدوياً في لوحة المرحلة 3.`,
        citations: [{ label: `محرك OCR: ${engine}` }],
        source: "local",
        insufficientData: true,
      };
    }
    const list = reads
      .slice(0, 6)
      .map((t) => `#${t.trackId} → رقم ${t.jerseyOcr!.number} (ثقة ${Math.round(t.jerseyOcr!.confidence * 100)}%)`)
      .join(" · ");
    return {
      answer: `محرك OCR: ${engine}. أرقام مقروءة بثقة: ${list || "لا شيء"}. ${uncertain.length > 0 ? `${uncertain.length} قراءات غير مؤكدة تحتاج مراجعة بصرية.` : ""} التصحيح اليدوي متاح دائماً ويعتبر الأرقام المدخلة يدوياً هي المرجع.`,
      citations: reads
        .filter((t) => t.jerseyOcr?.cropFilename)
        .slice(0, 3)
        .map((t) => ({ label: `لقطة قراءة المسار #${t.trackId} (${t.jerseyOcr!.cropFilename})` })),
      source: "local",
    };
  }

  // 4) Top involvement player
  if (includesAny(q, ["اقرب لاعب", "افضل لاعب", "مساهمه", "الاعلى", "المتميز"])) {
    const top = report?.involvement?.[0];
    if (!top) return insufficient("لم تُحسب المساهمات بعد — ولّد التقرير أولاً.");
    const name = top.playerName
      ? `${top.playerName}${top.jerseyNumber !== null ? ` (#${top.jerseyNumber})` : ""}`
      : `المسار #${top.trackId}`;
    top.evidenceTimes.slice(0, 3).forEach((t) =>
      citations.push({ t, label: `قرب من الكرة عند ${fmtTime(t)}` })
    );
    return {
      answer: `${name} كان الأقرب للكرة في ${top.proximityEvents} لحظة (${Math.round(top.sharePct * 100)}%) داخل النطاق ${ctx.windowLabel}. المؤشر يقيس القرب المكاني للكرة لا ملكيتها الفعلية.`,
      citations,
      source: "local",
    };
  }

  // 5) Report summary / findings
  if (includesAny(q, ["التقرير", "ملخص", "اهم ملاحظات", "نتائج التحليل", "ما الذي"])) {
    if (!report) return insufficient("التقرير غير مولّد لهذه المهمة بعد.");
    const attention = report.findings.filter((f) => f.severity === "attention");
    const lines = report.findings.slice(0, 4).map((f) => `• ${f.title}: ${f.metricValue}`);
    report.findings
      .flatMap((f) => f.evidence)
      .slice(0, 3)
      .forEach((e) => citations.push(e));
    return {
      answer: `${report.summary}\n\nأبرز المؤشرات:\n${lines.join("\n")}${
        attention.length > 0
          ? `\n\n${attention.length} نقاط تحتاج انتباهاً: ${attention.map((a) => a.title).join("، ")}.`
          : ""
      }`,
      citations,
      source: "local",
    };
  }

  // 6) Recommendations grounded in attention findings
  if (includesAny(q, ["توصيه", "نصيحه", "ما يجب", "تحسين", "تمارين"])) {
    if (!report) return insufficient("التقرير غير مولّد — التوصيات تُشتق من نتائج فعلية فقط.");
    const attention = report.findings.filter((f) => f.severity === "attention");
    if (attention.length === 0) {
      return {
        answer: `لا توجد نقاط سلبية واضحة في بيانات هذا النطاق (${ctx.windowLabel}) لتوصيات مستندة إليها. المؤشرات ضمن المدى الطبيعي حسب التصنيف الآلي — راجع اللقطات المرفقة قبل أي قرار تدريبي.`,
        citations: [],
        source: "local",
      };
    }
    const recs = attention.map((f) => `• ${f.title}: ${f.detail.split(".")[0]}.`).join("\n");
    attention.forEach((f) => f.evidence.slice(0, 1).forEach((e) => citations.push(e)));
    return {
      answer: `توصيات مستندة إلى نتائج معالجة النطاق ${ctx.windowLabel}:\n${recs}\n\nهذه نقاط قابلة للتحقق من اللقطات، وليست أحكاماً نهائية — الحسم للمدرب.`,
      citations,
      source: "local",
    };
  }

  // 7) Goalkeeper
  if (includesAny(q, ["حارس", "المرمى"])) {
    const gks = ctx.players.filter((p) => p.position.includes("حارس"));
    if (gks.length === 0) {
      return {
        answer: "لا يوجد حارس مسجّل في سجل المباراة — لا يفترض النظام مَن الحارس. أضفه من سجل اللاعبين واربط مساره ثم ولّد تقرير حراس المرمى.",
        citations: [],
        source: "local",
        insufficientData: true,
      };
    }
    const gk = gks[0];
    const linked = (gk.trackerIds || []).length;
    if (report) {
      const gkFindings = report.findings.filter((f) => f.id.startsWith("gk-"));
      if (gkFindings.length > 0) {
        gkFindings.forEach((f) => f.evidence.slice(0, 1).forEach((e) => citations.push(e)));
        return {
          answer: `${gkFindings.map((f) => f.title + ": " + f.detail).join("\n")}`,
          citations,
          source: "local",
        };
      }
    }
    return {
      answer: `الحارس المسجّل: ${gk.playerName} — مرتبط بـ${linked} مسار تتبّع. ${
        linked === 0
          ? "اربط المسار من لوحة المرحلة 3 لتفعيل مؤشرات النطاق والتغطية."
          : "ولّد تقرير حراس المرمى لعرض نطاق الحركة."
      }`,
      citations: [],
      source: "local",
      insufficientData: linked === 0,
    };
  }

  // 8) Named player / jersey number lookup
  const mentioned = ctx.players.find(
    (p) => p.playerName && q.includes(normalize(p.playerName).slice(0, Math.max(3, Math.min(6, p.playerName.length))))
  );
  const jerseyMatch = q.match(/#?(\d{1,2})\b/);
  const byJersey = jerseyMatch
    ? ctx.players.find((p) => p.jerseyNumber === Number(jerseyMatch[1]))
    : undefined;
  const player = mentioned || byJersey;
  if (player && includesAny(q, ["لاعب", "اعمل", "اداء", " رقم", "ilo", player.playerName])) {
    const linkedTracks = tracking?.tracks.filter((t) => (player.trackerIds || []).includes(t.trackId)) || [];
    const own = report?.involvement.filter((r) => (player.trackerIds || []).includes(r.trackId)) || [];
    const events = own.reduce((a, b) => a + b.proximityEvents, 0);
    own.flatMap((r) => r.evidenceTimes).slice(0, 3).forEach((t) =>
      citations.push({ t, label: `قرب من الكرة عند ${fmtTime(t)}` })
    );
    if (linkedTracks.length === 0) {
      return {
        answer: `${player.playerName}${player.jerseyNumber !== null ? ` (#${player.jerseyNumber})` : ""} مسجّل في السجل لكن بدون مسار تتبّع مرتبط — اربطه من لوحة المرحلة 3 لعرض مؤشراته الفردية.`,
        citations: [],
        source: "local",
        insufficientData: true,
      };
    }
    const firstSeen = Math.min(...linkedTracks.map((t) => t.firstSeenSec));
    const lastSeen = Math.max(...linkedTracks.map((t) => t.lastSeenSec));
    return {
      answer: `${player.playerName}${player.jerseyNumber !== null ? ` (#${player.jerseyNumber})` : ""} (${player.position}): ظهر في ${linkedTracks.length} مسار بين ${fmtTime(firstSeen)} و${fmtTime(lastSeen)}، مع ${events} لحظة قرب من الكرة داخل النطاق. الرقم ${player.verifiedByCoach ? "معتمد يدوياً من المدرب" : "من قراءة OCR بانتظار اعتمادك"}.`,
      citations,
      source: "local",
    };
  }

  // 9) Time window
  if (includesAny(q, ["الوقت", "الدقيقه", "النطاق", "الفتره", "متى"])) {
    return {
      answer: `هذا التحليل مقصور حصراً على النطاق ${ctx.windowLabel} من المباراة (نوع التحليل: ${ctx.analysisTypeLabel}). لا أستخرج أي حدث خارج هذا النطاق.`,
      citations: [{ label: `النطاق: ${ctx.windowLabel}` }],
      source: "local",
    };
  }

  // 10) Evidence / keyframes
  if (includesAny(q, ["لقطه", "شاهد", "دليل", "ادله", "برهان"])) {
    const kfs = tracking?.keyframes || [];
    if (kfs.length === 0) return insufficient("لا توجد لقطات تحقق محفوظة لهذه المهمة.");
    return {
      answer: `توجد ${kfs.length} لقطة تحقق مرسومة بالbounding boxes والتوقيت الأصلي. أقربها: ${kfs
        .slice(0, 3)
        .map((k) => `${k.timestampLabel} (${k.playersCount} لاعبين)`)
        .join(" · ")}. افتح لوحة المرحلة 3/4 للمطابقة مع جدول اللقطات.`,
      citations: kfs.slice(0, 3).map((k) => ({
        t: k.timestampSec,
        label: `لقطة ${k.timestampLabel}`,
      })),
      source: "local",
    };
  }

  return {
    answer: `أجيب فقط من نتائج المعالجة الموثقة للنطاق ${ctx.windowLabel}. جرّب أحد هذه الأسئلة:\n${SUGGESTIONS.map((s) => `• ${s}`).join("\n")}`,
    citations: [],
    source: "local",
    insufficientData: false,
  };
}

function insufficient(msg: string): AssistantResponse {
  return { answer: msg, citations: [], source: "local", insufficientData: true };
}

function buildContextDigest(ctx: AssistantContext): string {
  const lines: string[] = [];
  lines.push(`المباراة: ${ctx.match.title} | ${ctx.match.teamOneName} ضد ${ctx.match.teamTwoName}`);
  lines.push(`النطاق: ${ctx.windowLabel} | نوع التحليل: ${ctx.analysisTypeLabel}`);
  if (ctx.tracking) {
    const t = ctx.tracking;
    lines.push(
      `التتبع: ${t.framesProcessed} إطاراً، ${t.totalPlayerTracks} مسار (T1=${t.teamOneTracks}, T2=${t.teamTwoTracks}, غير مؤكد=${t.uncertainTracks})، رصد الكرة ${Math.round(t.ballDetectionRate * 100)}%، محرك ${t.trackerEngine}، OCR=${t.ocrEngine || "n/a"}`
    );
    const reads = t.tracks
      .filter((x) => x.jerseyOcr?.state === "read")
      .map((x) => `#${x.trackId}=رقم${x.jerseyOcr!.number}(ثقة${Math.round(x.jerseyOcr!.confidence * 100)}%)`);
    if (reads.length) lines.push(`أرقام مقروءة: ${reads.join(", ")}`);
  }
  if (ctx.report) {
    lines.push(`التقرير: ${ctx.report.summary}`);
    ctx.report.findings.forEach((f) =>
      lines.push(`- [${f.severity}] ${f.title} | ${f.metricLabel}=${f.metricValue} | ${f.detail}`)
    );
    if (ctx.report.involvement.length) {
      lines.push(
        `المساهمة: ${ctx.report.involvement
          .slice(0, 5)
          .map((r) => `#${r.trackId}:${r.proximityEvents}(${Math.round(r.sharePct * 100)}%)`)
          .join(", ")}`
      );
    }
    ctx.report.caveats.forEach((c) => lines.push(`مصداقية: ${c}`));
  }
  if (ctx.players.length) {
    lines.push(
      `سجل المدرب: ${ctx.players
        .map((p) => `${p.playerName}#${p.jerseyNumber ?? "?"}(${p.position}, مسارات:[${(p.trackerIds || []).join(",")}])`)
        .join(" | ")}`
    );
  }
  return lines.join("\n");
}

/**
 * Asks the assistant: local engine by default; optional OpenAI-compatible LLM
 * (AI_PROVIDER_API_KEY) receives ONLY the documented context digest.
 */
export async function askAssistant(
  question: string,
  ctx: AssistantContext
): Promise<AssistantResponse> {
  const apiKey = process.env.AI_PROVIDER_API_KEY?.trim();
  const baseUrl = (process.env.AI_PROVIDER_BASE_URL || "https://api.openai.com/v1").replace(
    /\/$/,
    ""
  );
  const model = process.env.AI_PROVIDER_MODEL || "gpt-4o-mini";

  if (!apiKey) {
    return answerLocally(question, ctx);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "أنت مساعد تحليل كرة القدم لمنصة AI FOOTBALL ANALYZER DZ. أجب بالعربية الفصحى المبسطة. " +
              "استخدم حصراً سياق البيانات المرفق (نتائج معالجة فيديو حقيقية). " +
              "لا تخترع أي رقم أو حدث أو اسم. إذا لم تتوفر بيانات تجيب عن السؤال فقل ذلك صراحة واذكر ما ينقص. " +
              "اذكر التوقيتات (MM:SS) كأدلة، وفرّق بين الحقيقة المرئية والاستنتاج الفني. " +
              "لا تدّع قياس سرعات أو مسافات أو تمريرات.",
          },
          {
            role: "user",
            content: `سياق التحليل الموثق:\n${buildContextDigest(ctx)}\n\nالسؤال: ${question}`,
          },
        ],
      }),
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (content) {
        // Still attach local citations so claims remain traceable to evidence
        const local = answerLocally(question, ctx);
        return { answer: content, citations: local.citations, source: "llm" };
      }
    }
  } catch {
    // fall through to local grounded engine
  }
  return answerLocally(question, ctx);
}
