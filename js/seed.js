export const SERVICE_CATEGORIES = [
  "Soins Visage",
  "Soins Mains/Pieds",
  "Massages",
  "Épilations",
  "Forfaits Épilation",
  "Maquillage",
  "Beauté du Regard"
];

export const PAYMENT_METHODS = [
  "Virement",
  "Virement clinique",
  "CB",
  "Chèque",
  "Espèces",
  "En attente",
  "Bon clinique"
];

export const DEFAULT_MESSAGE_TEMPLATES = {
  relance:
    "Bonjour {prenom} ✨\nC'est {institut}. Cela fait un petit moment que je ne me suis pas déplacée chez vous ! Souhaitez-vous réserver un créneau soin ou épilation à domicile cette semaine ?\nÀ très vite !",
  saison:
    "Bonjour {prenom} ✨\nOffrez-vous une parenthèse bien-être à la maison : Soin Visage Hydra-Éclat ou Massage Corps aux huiles tièdes. Dites-moi quel créneau vous arrangerait !",
  creneau:
    "Bonjour {prenom} 🌿\nUn créneau à domicile vient de se libérer dans votre secteur ({ville}). Faites-moi signe si vous souhaitez en profiter !",
  anniversaire:
    "Joyeux anniversaire {prenom} 🎂✨\nPour célébrer votre journée, {institut} vous offre -15 % sur votre prochain soin à domicile ce mois-ci !"
};

export const DEFAULT_STATE = {
  version: "4.8.0",
  profile: {
    businessName: "Mon Institut",
    practitionerName: "Esthéticienne à Domicile",
    homeAddress: "12 Rue des Korrigans, 56700 Kervignac",
    phone: "06 00 00 00 00",
    siret: "",
    urssafRate: 21.2
  },
  messageTemplates: { ...DEFAULT_MESSAGE_TEMPLATES },
  services: [
    {
      id: "srv_1",
      name: "Soin Visage Hydra-Éclat Sur-Mesure",
      category: "Soins Visage",
      duration: 60,
      price: 68,
      active: true
    },
    {
      id: "srv_2",
      name: "Soin Visage Lift & Éclat Jeunesse",
      category: "Soins Visage",
      duration: 75,
      price: 85,
      active: true
    },
    {
      id: "srv_3",
      name: "Beauté des Mains Complète & Semi-Permanent",
      category: "Soins Mains/Pieds",
      duration: 60,
      price: 46,
      active: true
    },
    {
      id: "srv_4",
      name: "Soin Spa des Pieds & Pose Vernis",
      category: "Soins Mains/Pieds",
      duration: 50,
      price: 48,
      active: true
    },
    {
      id: "srv_5",
      name: "Massage Corps Relaxant aux Huiles Tièdes",
      category: "Massages",
      duration: 60,
      price: 75,
      active: true
    },
    {
      id: "srv_6",
      name: "Massage Dos & Nuque Décontracturant",
      category: "Massages",
      duration: 40,
      price: 52,
      active: true
    },
    {
      id: "srv_7",
      name: "Forfait Épilation Jambes Complètes + Maillot + Aisselles",
      category: "Forfaits Épilation",
      duration: 60,
      price: 52,
      active: true
    },
    {
      id: "srv_8",
      name: "Maquillage Jour ou Événementiel à Domicile",
      category: "Maquillage",
      duration: 45,
      price: 55,
      active: true
    },
    {
      id: "srv_9",
      name: "Rehaussement & Teinture de Cils + Sourcils",
      category: "Beauté du Regard",
      duration: 60,
      price: 58,
      active: true
    }
  ],
  clients: [
    {
      id: "cli_1",
      firstName: "Camille",
      lastName: "Le Gall",
      phone: "06 14 28 53 90",
      email: "camille.legall@exemple.fr",
      address: "14 Rue des Bruyères",
      postalCode: "56700",
      city: "Kervignac",
      distanceKm: 4.5,
      travelMin: 10,
      skinType: "Sensible & déshydratée",
      allergies: "Huiles essentielles d'agrumes, colophane",
      notes: "Cire basse température uniquement. Stationnement devant le garage.",
      birthday: "1991-05-18",
      lastVisit: "2026-12-10",
      totalSpent: 136,
      visitCount: 2
    },
    {
      id: "cli_2",
      firstName: "Élodie",
      lastName: "Marrec",
      phone: "06 45 89 12 30",
      email: "",
      address: "8 Impasse du Verger",
      postalCode: "56700",
      city: "Hennebont",
      distanceKm: 9.2,
      travelMin: 16,
      skinType: "Mixte à imperfections",
      allergies: "Aucune connue",
      notes: "Aime la pression ferme lors des massages. Préfère les créneaux entre 13h30 et 17h.",
      birthday: "1986-11-04",
      lastVisit: "2026-09-12",
      totalSpent: 150,
      visitCount: 2
    },
    {
      id: "cli_3",
      firstName: "Sophie",
      lastName: "Kerbrat",
      phone: "06 78 21 90 44",
      email: "sophie.kerbrat@exemple.fr",
      address: "22 Avenue de l'Océan",
      postalCode: "56680",
      city: "Plouhinec",
      distanceKm: 14.8,
      travelMin: 22,
      skinType: "Sèche & mature",
      allergies: "Parfums synthétiques",
      notes: "Digicode portail : 4812.",
      birthday: "1978-02-23",
      lastVisit: "2026-11-19",
      totalSpent: 255,
      visitCount: 3
    }
  ],
  appointments: [],
  expenses: [],
  campaigns: []
};
