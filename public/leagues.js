// Extra teams that are not in the big catalog (ESPN has no Moroccan league).
// Their logos come from TheSportsDB the first time, then are saved on disk.
// Add any team name here if the search can't find it.
window.TEAMS = [
  'Raja Casablanca', 'AS FAR', 'RS Berkane', 'FUS Rabat', 'Maghreb Fes', 'Moghreb Tetouan', 'Hassania Agadir',
  'Ittihad Tanger', 'Olympic Safi', 'Difaa El Jadida', 'Renaissance Zemamra', 'Union Touarga', 'Kawkab Marrakech', 'Olympique Dcheira', 'CODM Meknes',
];

// Nicknames and short names → team name. Official codes (PSG, MAR, RMA, JUV…) work without being listed here.
window.ALIASES = {
  // clubs
  'barca': 'Barcelona', 'barça': 'Barcelona', 'fcb': 'Barcelona', 'real': 'Real Madrid', 'rmcf': 'Real Madrid', 'madrid': 'Real Madrid',
  'atleti': 'Atlético Madrid', 'atm': 'Atlético Madrid', 'betis': 'Real Betis', 'sociedad': 'Real Sociedad', 'athletic': 'Athletic Club',
  'man utd': 'Manchester United', 'man united': 'Manchester United', 'mufc': 'Manchester United', 'mun': 'Manchester United', 'united': 'Manchester United',
  'man city': 'Manchester City', 'mcfc': 'Manchester City', 'mci': 'Manchester City', 'city': 'Manchester City',
  'lfc': 'Liverpool', 'liv': 'Liverpool', 'cfc': 'Chelsea', 'che': 'Chelsea', 'afc': 'Arsenal', 'ars': 'Arsenal', 'gunners': 'Arsenal',
  'spurs': 'Tottenham Hotspur', 'tot': 'Tottenham Hotspur', 'whu': 'West Ham United', 'nufc': 'Newcastle United', 'villa': 'Aston Villa',
  'forest': 'Nottingham Forest', 'nffc': 'Nottingham Forest', 'wolves': 'Wolverhampton Wanderers', 'palace': 'Crystal Palace', 'brighton': 'Brighton & Hove Albion',
  'psg': 'Paris Saint-Germain', 'paris': 'Paris Saint-Germain', 'om': 'Marseille', 'ol': 'Lyon', 'asm': 'AS Monaco', 'losc': 'Lille',
  'inter': 'Internazionale', 'inter milan': 'Internazionale', 'juve': 'Juventus', 'milan': 'AC Milan', 'acm': 'AC Milan', 'roma': 'AS Roma', 'asr': 'AS Roma',
  'bayern': 'Bayern Munich', 'fcbayern': 'Bayern Munich', 'bvb': 'Borussia Dortmund', 'dortmund': 'Borussia Dortmund', 'leverkusen': 'Bayer Leverkusen', 'b04': 'Bayer Leverkusen',
  'leipzig': 'RB Leipzig', 'rbl': 'RB Leipzig', 'gladbach': "Borussia Mönchengladbach", 'bmg': "Borussia Mönchengladbach",
  'porto': 'FC Porto', 'sporting': 'Sporting CP', 'scp': 'Sporting CP', 'slb': 'Benfica', 'ajax': 'Ajax Amsterdam', 'psv': 'PSV Eindhoven',
  'gala': 'Galatasaray', 'gs': 'Galatasaray', 'fener': 'Fenerbahce', 'fb': 'Fenerbahce', 'bjk': 'Besiktas', 'besiktas': 'Besiktas',
  'hilal': 'Al Hilal', 'nassr': 'Al Nassr', 'ittihad': 'Al Ittihad', 'ahly': 'Al Ahly', 'miami': 'Inter Miami CF',
  // Botola
  'wac': 'Wydad AC', 'wydad': 'Wydad AC', 'raja': 'Raja Casablanca', 'rca': 'Raja Casablanca', 'far': 'AS FAR', 'asfar': 'AS FAR',
  'rsb': 'RS Berkane', 'berkane': 'RS Berkane', 'fus': 'FUS Rabat', 'mas': 'Maghreb Fes', 'mat': 'Moghreb Tetouan', 'husa': 'Hassania Agadir', 'irt': 'Ittihad Tanger',
  // countries (other languages and short forms)
  'maroc': 'Morocco', 'al maghrib': 'Morocco', 'atlas lions': 'Morocco', 'algerie': 'Algeria', 'dz': 'Algeria', 'tunisie': 'Tunisia', 'egypte': 'Egypt', 'misr': 'Egypt',
  'senegal': 'Senegal', 'cote d\'ivoire': 'Ivory Coast', 'côte d\'ivoire': 'Ivory Coast', 'civ': 'Ivory Coast', 'ksa': 'Saudi Arabia', 'saudi': 'Saudi Arabia',
  'uae': 'United Arab Emirates', 'emirates': 'United Arab Emirates', 'usa': 'United States', 'us': 'United States', 'america': 'United States',
  'korea': 'South Korea', 'holland': 'Netherlands', 'espana': 'Spain', 'españa': 'Spain', 'espagne': 'Spain', 'allemagne': 'Germany', 'deutschland': 'Germany',
  'angleterre': 'England', 'italie': 'Italy', 'italia': 'Italy', 'bresil': 'Brazil', 'brasil': 'Brazil', 'argentine': 'Argentina', 'belgique': 'Belgium',
  'pays-bas': 'Netherlands', 'suisse': 'Switzerland', 'croatie': 'Croatia', 'turkey': 'Türkiye', 'turquie': 'Türkiye', 'turkiye': 'Türkiye', 'qatar': 'Qatar',
};
