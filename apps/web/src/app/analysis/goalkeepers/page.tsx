import React from "react";
import { AnalysisSectionView } from "@/components/AnalysisSectionView";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { listMatches } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function GoalkeepersAnalysisPage() {
  return withAuthenticatedShell(({ user }) => {
    const matches = listMatches(user.id);
    return (
      <AnalysisSectionView
        title="تحليل حراس المرمى"
        subtitle="تقييم متخصص لتمركز حارس المرمى، التصديات، التعامل مع الكرات العالية، الخروج من المرمى، اللعب بالقدم، واتخاذ القرار."
        stageDeliveredIn="جاهز لتحديد النطاق الزمني في المرحلة 1 · التنفيذ المتخصص في المرحلة 4"
        filterTypes={["goalkeeper"]}
        matches={matches}
        plannedMetrics={[
          "التمركز بالنسبة لزاوية التسديد وخط المرمى.",
          "التصديات وردة الفعل، والتعامل مع العرضيات والكرات العالية.",
          "توقيت الخروج من المرمى (Sweeper Keeper)، اللعب بالقدم، واتخاذ القرار والأخطاء الفنية.",
        ]}
        credibilityRules={[
          "إذا لم يظهر حارس المرمى بوضوح في إطارات الفترة الزمنية المحددة، يصرّح النظام بذلك صراحة.",
          "كل تقييم مرتبط بلقطة زمنية محددة داخل الفيديو الأصلي.",
        ]}
      />
    );
  });
}
