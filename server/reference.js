/* Static reference data shared by pricing and the public catalogue */
export const airports = [
  {
    "code": "JFK",
    "city": "New York",
    "name": "John F. Kennedy",
    "lat": 40.64,
    "lng": -73.78
  },
  {
    "code": "TEB",
    "city": "New York (Teterboro)",
    "name": "Teterboro",
    "lat": 40.85,
    "lng": -74.06,
    "private": true
  },
  {
    "code": "LAX",
    "city": "Los Angeles",
    "name": "Los Angeles Intl",
    "lat": 33.94,
    "lng": -118.41
  },
  {
    "code": "VNY",
    "city": "Los Angeles (Van Nuys)",
    "name": "Van Nuys",
    "lat": 34.21,
    "lng": -118.49,
    "private": true
  },
  {
    "code": "MIA",
    "city": "Miami",
    "name": "Miami Intl",
    "lat": 25.79,
    "lng": -80.29
  },
  {
    "code": "LHR",
    "city": "London",
    "name": "Heathrow",
    "lat": 51.47,
    "lng": -0.45
  },
  {
    "code": "FAB",
    "city": "London (Farnborough)",
    "name": "Farnborough",
    "lat": 51.28,
    "lng": -0.78,
    "private": true
  },
  {
    "code": "CDG",
    "city": "Paris",
    "name": "Charles de Gaulle",
    "lat": 49.01,
    "lng": 2.55
  },
  {
    "code": "LBG",
    "city": "Paris (Le Bourget)",
    "name": "Le Bourget",
    "lat": 48.97,
    "lng": 2.44,
    "private": true
  },
  {
    "code": "NCE",
    "city": "Nice",
    "name": "Côte d'Azur",
    "lat": 43.66,
    "lng": 7.21
  },
  {
    "code": "MXP",
    "city": "Milan",
    "name": "Malpensa",
    "lat": 45.63,
    "lng": 8.72
  },
  {
    "code": "DXB",
    "city": "Dubai",
    "name": "Dubai Intl",
    "lat": 25.25,
    "lng": 55.36
  },
  {
    "code": "RSI",
    "city": "Red Sea",
    "name": "Red Sea Intl",
    "lat": 25.84,
    "lng": 36.97
  },
  {
    "code": "MLE",
    "city": "Malé",
    "name": "Velana Intl",
    "lat": 4.19,
    "lng": 73.53
  },
  {
    "code": "SIN",
    "city": "Singapore",
    "name": "Changi",
    "lat": 1.36,
    "lng": 103.99
  },
  {
    "code": "HAN",
    "city": "Hanoi",
    "name": "Noi Bai",
    "lat": 21.22,
    "lng": 105.81
  },
  {
    "code": "HKG",
    "city": "Hong Kong",
    "name": "Hong Kong Intl",
    "lat": 22.31,
    "lng": 113.92
  },
  {
    "code": "SYD",
    "city": "Sydney",
    "name": "Kingsford Smith",
    "lat": -33.94,
    "lng": 151.18
  },
  {
    "code": "CNS",
    "city": "Cairns",
    "name": "Cairns",
    "lat": -16.88,
    "lng": 145.75
  },
  {
    "code": "ISB",
    "city": "Islamabad",
    "name": "Islamabad Intl",
    "lat": 33.55,
    "lng": 72.83
  },
  {
    "code": "SJO",
    "city": "San José, CR",
    "name": "Juan Santamaría",
    "lat": 9.99,
    "lng": -84.2
  },
  {
    "code": "LIR",
    "city": "Liberia, CR",
    "name": "Guanacaste",
    "lat": 10.59,
    "lng": -85.54
  }
];

export const carriers = [
  {
    "code": "AU",
    "name": "Aurelian Airways"
  },
  {
    "code": "MR",
    "name": "Meridian Air"
  },
  {
    "code": "VP",
    "name": "Verdant Pacific"
  },
  {
    "code": "CA",
    "name": "Crown Atlantic"
  },
  {
    "code": "SE",
    "name": "Solenne"
  }
];

export const cabins = {
  "economy": {
    "label": "Premium Economy",
    "mult": 0.18
  },
  "business": {
    "label": "Business",
    "mult": 0.55
  },
  "first": {
    "label": "First",
    "mult": 1
  }
};
