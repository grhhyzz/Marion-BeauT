export const SERVICE_CATEGORIES = [
  "Soins Visage",
  "Soins Main/Pied",
  "Massages",
  "Épilations",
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

export const DEFAULT_STATE = {
  version: "4.5.0",
  profile: {
    businessName: "Mon Institut",
    practitionerName: "Esthéticienne à Domicile",
    homeAddress: "12 Rue des Korrigans, 56700 Kervignac",
    phone: "06 00 00 00 00",
    siret: "",
    urssafRate: 21.2
  },
  services: [
    {
      id: "srv_1",
      name: "Soin Visage Hydra-Éclat Sur-Mesure",
      category: "Soins Visage",
      duration: 60,
      price: 68,
      description: "Double nettoyage, gommage enzymatique, modelage facial drainant et masque bio-cellulose.",
      active: true
    },
    {
      id: "srv_2",
      name: "Soin Visage Lift & Éclat Jeunesse",
      category: "Soins Visage",
      duration: 75,
      price: 85,
      description: "Massage liftant profond, stimulation des points d'acupression et sérum repulpant.",
      active: true
    },
    {
      id: "srv_3",
      name: "Beauté des Mains Complète & Semi-Permanent",
      category: "Soins Main/Pied",
      duration: 60,
      price: 46,
      description: "Limage, travail des cuticules, pose de vernis semi-permanent renforcé et huile nourrissante.",
      active: true
    },
    {
      id: "srv_4",
      name: "Soin Spa des Pieds & Pose Vernis",
      category: "Soins Main/Pied",
      duration: 50,
      price: 48,
      description: "Traitement anti-callosités doux, gommage, modelage plantaire et hydratation intense.",
      active: true
    },
    {
      id: "srv_5",
      name: "Massage Corps Relaxant aux Huiles Tièdes",
      category: "Massages",
      duration: 60,
      price: 75,
      description: "Modelage enveloppant aux huiles végétales tièdes sur table de massage installée à domicile.",
      active: true
    },
    {
      id: "srv_6",
      name: "Massage Dos & Nuque Décontracturant",
      category: "Massages",
      duration: 40,
      price: 52,
      description: "Ciblé tensions dorsales et cervicales, manœuvres drainantes et délassantes.",
      active: true
    },
    {
      id: "srv_7",
      name: "Forfait Épilation Jambes Complètes + Maillot + Aisselles",
      category: "Épilations",
      duration: 60,
      price: 52,
      description: "Cire haute tolérance basse température, lotion apaisante post-épilation.",
      active: true
    },
    {
      id: "srv_8",
      name: "Maquillage Jour ou Événementiel à Domicile",
      category: "Maquillage",
      duration: 45,
      price: 55,
      description: "Teint lumineux longue tenue, mise en valeur du regard et des lèvres adaptée à l'occasion.",
      active: true
    },
    {
      id: "srv_9",
      name: "Rehaussement & Teinture de Cils + Sourcils",
      category: "Beauté du Regard",
      duration: 60,
      price: 58,
      description: "Courbure naturelle durable, teinture intense et restructuration des sourcils.",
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
  appointments: [
    {
      id: "apt_1",
      date: "2026-12-10",
      startTime: "09:30",
      clientId: "cli_1",
      serviceIds: ["srv_1"],
      duration: 60,
      totalPrice: 68,
      status: "paid",
      paymentMethod: "CB",
      paidDate: "2026-12-10",
      notes: "Soin Hydra-Éclat réalisé avec masque apaisant."
    },
    {
      id: "apt_2",
      date: "2026-12-10",
      startTime: "14:00",
      clientId: "cli_2",
      serviceIds: ["srv_7"],
      duration: 60,
      totalPrice: 52,
      status: "pending",
      paymentMethod: "En attente",
      notes: ""
    },
    {
      id: "apt_3",
      date: "2026-12-10",
      startTime: "16:30",
      clientId: "cli_3",
      serviceIds: ["srv_2"],
      duration: 75,
      totalPrice: 85,
      status: "bon",
      paymentMethod: "Bon clinique",
      notes: "Séance avec bon clinique en cours."
    },
    {
      id: "apt_4",
      date: "2026-12-11",
      startTime: "10:00",
      clientId: "cli_1",
      serviceIds: ["srv_3", "srv_9"],
      duration: 120,
      totalPrice: 104,
      status: "confirmed",
      paymentMethod: "",
      notes: "Duo beauté des mains + beauté du regard."
    }
  ],
  expenses: [],
  campaigns: [
    {
      id: "cmp_1",
      date: "2026-12-01",
      title: "Relance épilation & soins d'hiver",
      channel: "SMS",
      recipientCount: 12,
      preview: "Bonjour Camille, votre esthéticienne à domicile vous propose ses créneaux douceur de décembre..."
    }
  ]
};
