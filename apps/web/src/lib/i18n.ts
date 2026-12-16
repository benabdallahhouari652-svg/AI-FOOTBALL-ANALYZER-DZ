import type { AnalysisType, Locale } from "./types";

export interface Dictionary {
  brandName: string;
  brandSubtitle: string;
  stageBadge: string;
  nav: {
    dashboard: string;
    newMatch: string;
    myMatches: string;
    teamAnalysis: string;
    playerAnalysis: string;
    goalkeeperAnalysis: string;
    tacticalAnalysis: string;
    reports: string;
    settings: string;
  };
  common: {
    signOut: string;
    signIn: string;
    save: string;
    cancel: string;
    delete: string;
    open: string;
    back: string;
    loading: string;
    noData: string;
    teamOne: string;
    teamTwo: string;
  };
  analysisTypes: Record<AnalysisType, { label: string; description: string }>;
}

const AR_DICT: Dictionary = {
  brandName: "AI FOOTBALL ANALYZER DZ",
  brandSubtitle: "التحليل الفني والتكتيكي الذكي",
  stageBadge: "المرحلة 2 · OpenCV + YOLO + ByteTrack",
  nav: {
    dashboard: "لوحة التحكم",
    newMatch: "مباراة جديدة",
    myMatches: "مبارياتي",
    teamAnalysis: "تحليل الفريق",
    playerAnalysis: "تحليل اللاعبين",
    goalkeeperAnalysis: "تحليل حراس المرمى",
    tacticalAnalysis: "التحليل التكتيكي",
    reports: "التقارير",
    settings: "إعدادات الحساب",
  },
  common: {
    signOut: "تسجيل الخروج",
    signIn: "تسجيل الدخول",
    save: "حفظ",
    cancel: "إلغاء",
    delete: "حذف",
    open: "عرض التفاصيل",
    back: "رجوع",
    loading: "جارٍ التحميل...",
    noData: "لا توجد بيانات بعد",
    teamOne: "الفريق الأول",
    teamTwo: "الفريق الثاني",
  },
  analysisTypes: {
    comprehensive: {
      label: "تحليل شامل للفريق",
      description: "تغطية دفاعية وهجومية وتكتيكية مرتبطة بالتوقيت الأصلي.",
    },
    defensive: {
      label: "التحليل الدفاعي",
      description: "التنظيم الدفاعي، التمركز، التغطية، الضغط، المساحات، والأخطاء.",
    },
    offensive: {
      label: "التحليل الهجومي",
      description: "بناء اللعب، التحركات، التمريرات المرئية، الاختراق، وإنهاء الهجمات.",
    },
    tactical: {
      label: "التحليل التكتيكي",
      description: "التحولات، الضغط العالي، استرجاع الكرة، واستغلال المساحات.",
    },
    goalkeeper: {
      label: "تحليل حراس المرمى",
      description: "التمركز، التصديات، الكرات العالية، الخروج، واللعب بالقدم.",
    },
    individual: {
      label: "تحليل لاعب محدد",
      description: "متابعة الأداء الفردي، التمركز، والقرارات للاعب معين.",
    },
  },
};

const FR_DICT: Dictionary = {
  brandName: "AI FOOTBALL ANALYZER DZ",
  brandSubtitle: "Analyse Technique & Tactique IA",
  stageBadge: "Phase 2 · OpenCV + YOLO + ByteTrack",
  nav: {
    dashboard: "Tableau de bord",
    newMatch: "Nouveau match",
    myMatches: "Mes matchs",
    teamAnalysis: "Analyse d'équipe",
    playerAnalysis: "Analyse des joueurs",
    goalkeeperAnalysis: "Analyse des gardiens",
    tacticalAnalysis: "Analyse tactique",
    reports: "Rapports",
    settings: "Paramètres du compte",
  },
  common: {
    signOut: "Déconnexion",
    signIn: "Connexion",
    save: "Enregistrer",
    cancel: "Annuler",
    delete: "Supprimer",
    open: "Ouvrir",
    back: "Retour",
    loading: "Chargement...",
    noData: "Aucune donnée disponible",
    teamOne: "Équipe 1",
    teamTwo: "Équipe 2",
  },
  analysisTypes: {
    comprehensive: {
      label: "Analyse complète",
      description: "Couverture défensive, offensive et tactique horodatée.",
    },
    defensive: {
      label: "Analyse défensive",
      description: "Organisation, placement, couverture, pressing et espaces.",
    },
    offensive: {
      label: "Analyse offensive",
      description: "Relance, appels, passes visibles, pénétration et finition.",
    },
    tactical: {
      label: "Analyse tactique",
      description: "Transitions, pressing haut, récupération et occupation des espaces.",
    },
    goalkeeper: {
      label: "Analyse des gardiens",
      description: "Placement, arrêts, balles aériennes, sorties et jeu au pied.",
    },
    individual: {
      label: "Analyse individuelle",
      description: "Suivi ciblé d'un joueur sélectionné sur la plage temporelle.",
    },
  },
};

const EN_DICT: Dictionary = {
  brandName: "AI FOOTBALL ANALYZER DZ",
  brandSubtitle: "Smart Technical & Tactical Analysis",
  stageBadge: "Stage 2 · OpenCV + YOLO + ByteTrack",
  nav: {
    dashboard: "Dashboard",
    newMatch: "New Match",
    myMatches: "My Matches",
    teamAnalysis: "Team Analysis",
    playerAnalysis: "Player Analysis",
    goalkeeperAnalysis: "Goalkeeper Analysis",
    tacticalAnalysis: "Tactical Analysis",
    reports: "Reports",
    settings: "Account Settings",
  },
  common: {
    signOut: "Sign Out",
    signIn: "Sign In",
    save: "Save",
    cancel: "Cancel",
    delete: "Delete",
    open: "Open",
    back: "Back",
    loading: "Loading...",
    noData: "No data yet",
    teamOne: "Team 1",
    teamTwo: "Team 2",
  },
  analysisTypes: {
    comprehensive: {
      label: "Comprehensive Team Analysis",
      description: "Defensive, offensive, and tactical review bound to original timestamps.",
    },
    defensive: {
      label: "Defensive Analysis",
      description: "Defensive shape, positioning, cover, pressing, spaces, and errors.",
    },
    offensive: {
      label: "Offensive Analysis",
      description: "Build-up, runs, visible passes, penetration, chance creation, finishing.",
    },
    tactical: {
      label: "Tactical Analysis",
      description: "Transitions, high press, ball recovery, and space exploitation.",
    },
    goalkeeper: {
      label: "Goalkeeper Analysis",
      description: "Positioning, saves, aerial claims, sweeping, and distribution.",
    },
    individual: {
      label: "Individual Player Analysis",
      description: "Focused review of a single player within the selected time window.",
    },
  },
};

export function getDictionary(locale: Locale = "ar"): Dictionary {
  if (locale === "fr") return FR_DICT;
  if (locale === "en") return EN_DICT;
  return AR_DICT;
}

/** Arabic display labels for analysis types (API responses & reports). */
export const ANALYSIS_TYPE_LABELS: Record<string, string> = {
  comprehensive: "تحليل شامل",
  defensive: "التحليل الدفاعي",
  offensive: "التحليل الهجومي",
  tactical: "التحليل التكتيكي",
  goalkeeper: "تحليل حراس المرمى",
  individual: "تحليل لاعب محدد",
};

export function getDirection(locale: Locale = "ar"): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr";
}
