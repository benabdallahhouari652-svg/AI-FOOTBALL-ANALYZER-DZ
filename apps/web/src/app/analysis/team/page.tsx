import React from "react";
import { AnalysisSectionView } from "@/components/AnalysisSectionView";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { listMatches } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function TeamAnalysisPage() {
  return withAuthenticatedShell(({ user }) => {
    const matches = listMatches(user.id);
    return (
      <AnalysisSectionView
        title="تحليل الفريق (الدفاعي والهجومي)"
        subtitle="مراجعة الأداء الجماعي للفريق المختار ضمن الفترة الزمنية المحددة فقط، مع ربط كل ملاحظة باللقطة والتوقيت الأصلي."
        stageDeliveredIn="جاهز للتجهيز في المرحلة 1 · التنفيذ البصري في المرحلتين 2 و4"
        filterTypes={["comprehensive", "defensive", "offensive"]}
        matches={matches}
        plannedMetrics={[
          "التنظيم الدفاعي، التمركز، التغطية، الضغط، المساحات المتروكة، والأخطاء الدفاعية.",
          "بناء اللعب، التحركات بدون كرة، التمريرات المرئية، الاختراق، صناعة الفرص، والإنهاء.",
          "نسبة الثقة في فصل لاعبي الفريق الأول عن الفريق الثاني وفق ألوان القمصان.",
        ]}
        credibilityRules={[
          "لا تُعرض أي نسب استحواذ أو أرقام تمريرات غير مقاسة فعلياً من إطارات الفيديو.",
          "جميع الملاحظات مرتبطة بتوقيت دقيق (MM:SS) ضمن الفترة المختارة فقط.",
          "يتم الفصل بوضوح بين الحقيقة المرئية في اللقطة والاستنتاج الفني.",
        ]}
      />
    );
  });
}
