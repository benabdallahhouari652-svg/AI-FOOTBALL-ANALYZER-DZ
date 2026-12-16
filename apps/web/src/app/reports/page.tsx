import React from "react";
import { AnalysisSectionView } from "@/components/AnalysisSectionView";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { listMatches } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  return withAuthenticatedShell(({ user }) => {
    const matches = listMatches(user.id);
    return (
      <AnalysisSectionView
        title="التقارير الفنية وتصدير PDF"
        subtitle="إصدار تقارير PDF احترافية تتضمن اسم المباراة، الفريق المختار، الفترة الزمنية، الملاحظات المدعومة باللقطات والتوقيت، والتوصيات التدريبية."
        stageDeliveredIn="البيانات الأساسية جاهزة في المرحلة 1 · توليد PDF والمساعد الذكي في المرحلة 5"
        matches={matches}
        plannedMetrics={[
          "تضمين اسم المباراة والفريق المختار والفترة الزمنية الأصلية بدقة.",
          "عرض ملخص التحليل، نقاط القوة والضعف، الأخطاء مع اللقطات والتوقيتات.",
          "إدراج التوصيات التدريبية والتمارين المقترحة + تحليل اللاعبين وحارس المرمى عند اختياره.",
        ]}
        credibilityRules={[
          "لا يتم توليد تقرير PDF بنتائج تحليلية مصطنعة قبل اكتمال المعالجة البصرية للمقطع.",
          "تستند إجابات المساعد الذكي والتقارير إلى مخرجات معالجة الفيديو فقط.",
        ]}
      />
    );
  });
}
