import React from "react";
import { AnalysisSectionView } from "@/components/AnalysisSectionView";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { listMatches } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function TacticalAnalysisPage() {
  return withAuthenticatedShell(({ user }) => {
    const matches = listMatches(user.id);
    return (
      <AnalysisSectionView
        title="التحليل التكتيكي"
        subtitle="تحليل الرسم التكتيكي عند توفر أدلة مرئية كافية، التحولات الهجومية والدفاعية، الضغط العالي، استرجاع الكرة، واستغلال المساحات."
        stageDeliveredIn="جاهز في المرحلة 1 لتحديد الفترات · المحرك التكتيكي في المرحلة 4"
        filterTypes={["tactical", "comprehensive"]}
        matches={matches}
        plannedMetrics={[
          "الرسم التكتيكي المرصود فقط عند توفر لقطة شاملة كافية للاعبين.",
          "التحولات السريعة (الدفاع → الهجوم والعكس) ومناطق استرجاع الكرة.",
          "الضغط العالي، إغلاق ممرات التمرير، واستغلال المساحات بين الخطوط.",
        ]}
        credibilityRules={[
          "لا يُخمن الرسم التكتيكي (مثلاً 4-3-3) إذا كانت زاوية الكاميرا لا تُظهر بقية خطوط الفريق.",
          "يمنع إدخال أي أحداث من خارج الفترة الزمنية المحددة.",
        ]}
      />
    );
  });
}
