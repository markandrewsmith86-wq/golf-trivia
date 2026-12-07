import { describe, expect, it } from 'vitest';
import { formsOf, matchAnswer, normalise } from './match';
import { answerTier, defaultBank, fixture } from './questions';
import type { TierId } from './types';

const verifiedMain = fixture.main.filter((q) => q.status === 'verified');

/** §6.3 exact counts, in order. */
const EXPECTED: Record<string, string> = {
  'm1-roi-counties':
    'Dublin 412, Cork 206, Kerry 64, Galway 52, Mayo 26, Donegal 20, Limerick 16, Clare 14, Tipperary 13, Wexford 12, Kilkenny 11, Waterford 10, Wicklow 10, Sligo 10, Kildare 10, Meath 10, Louth 10, Westmeath 10, Roscommon 10, Cavan 10, Monaghan 8, Leitrim 6, Longford 5, Carlow 4, Laois 3, Offaly 2',
  'm1-us-states-mno':
    'New York 420, Michigan 204, Massachusetts 66, Nevada 55, Ohio 50, Oregon 24, Minnesota 18, North Carolina 15, Maryland 13, Mississippi 12, Missouri 11, Maine 10, New Mexico 10, Montana 10, Oklahoma 10, New Jersey 10, Nebraska 7, New Hampshire 5, North Dakota 3',
  'm1-eu-members':
    'France 410, Germany 201, Italy 58, Spain 52, Ireland 50, Netherlands 18, Belgium 14, Portugal 12, Austria 11, Greece 10, Poland 10, Sweden 10, Denmark 10, Finland 10, Czechia 10, Hungary 10, Croatia 10, Romania 10, Malta 10, Bulgaria 10, Luxembourg 10, Cyprus 6, Slovakia 5, Slovenia 4, Estonia 3, Latvia 2, Lithuania 1',
  'm1-greek-letters':
    'Alpha 414, Beta 205, Omega 62, Delta 54, Pi 50, Gamma 22, Sigma 18, Theta 15, Lambda 13, Epsilon 12, Phi 11, Mu 10, Psi 10, Chi 10, Rho 10, Zeta 10, Tau 10, Eta 10, Iota 6, Kappa 5, Nu 4, Xi 3, Omicron 2, Upsilon 1',
  'm1-first-20-elements':
    'Hydrogen 418, Oxygen 210, Carbon 70, Helium 60, Nitrogen 52, Sodium 24, Calcium 18, Chlorine 15, Neon 13, Potassium 12, Magnesium 11, Lithium 10, Aluminium 10, Silicon 10, Sulfur 10, Argon 7, Fluorine 5, Phosphorus 3, Boron 2, Beryllium 1',
  'm1-south-america':
    'Brazil 430, Argentina 240, Colombia 90, Peru 70, Chile 60, Venezuela 30, Ecuador 22, Bolivia 16, Uruguay 12, Paraguay 10, Guyana 6, Suriname 4',
  'm1-eu-capitals':
    'Paris 411, Berlin 202, Rome 60, Madrid 54, Dublin 50, Amsterdam 18, Brussels 14, Lisbon 12, Vienna 11, Athens 10, Stockholm 10, Copenhagen 10, Warsaw 10, Prague 10, Helsinki 10, Budapest 10, Luxembourg 10, Valletta 10, Bucharest 10, Sofia 10, Zagreb 10, Nicosia 7, Tallinn 5, Riga 4, Vilnius 3, Bratislava 2, Ljubljana 1',
  'm1-eu-languages':
    'English 415, French 208, German 64, Spanish 55, Italian 50, Irish 22, Portuguese 17, Dutch 14, Polish 12, Greek 11, Swedish 10, Danish 10, Finnish 10, Czech 10, Hungarian 10, Romanian 10, Croatian 10, Bulgarian 10, Maltese 6, Slovak 5, Slovenian 4, Estonian 3, Latvian 2, Lithuanian 1',
  'm1-soviet-republics':
    'Russia 435, Ukraine 240, Belarus 70, Georgia 60, Kazakhstan 55, Lithuania 30, Latvia 22, Estonia 20, Armenia 15, Uzbekistan 12, Azerbaijan 10, Moldova 10, Kyrgyzstan 5, Tajikistan 3, Turkmenistan 2',
};

const PROMPTS: Record<string, string> = {
  'm1-roi-counties': 'Name one of the 26 counties of the Republic of Ireland.',
  'm1-us-states-mno': 'Name a US state whose name begins with M, N or O.',
  'm1-eu-members': 'Name a member state of the European Union.',
  'm1-greek-letters': 'Name a letter of the Greek alphabet.',
  'm1-first-20-elements': 'Name one of the first 20 chemical elements (atomic numbers 1 to 20).',
  'm1-south-america': 'Name a sovereign country in South America.',
  'm1-eu-capitals': 'Name the capital city of a European Union member state.',
  'm1-eu-languages': 'Name an official language of the European Union.',
  'm1-soviet-republics': 'Name a country that was one of the 15 republics of the Soviet Union.',
};

/**
 * Independently typed reference lists of each closed set (checked against standard references:
 * the Republic's 26 counties, the 19 M/N/O US states, the 27 EU members since 2020, the 24-letter
 * Greek alphabet, elements 1–20, the 12 sovereign South American states, EU capitals, the 24 EU
 * official languages, and the 15 union republics of the USSR).
 */
const REFERENCE: Record<string, string[]> = {
  'm1-roi-counties': [
    'Carlow', 'Cavan', 'Clare', 'Cork', 'Donegal', 'Dublin', 'Galway', 'Kerry', 'Kildare', 'Kilkenny', 'Laois',
    'Leitrim', 'Limerick', 'Longford', 'Louth', 'Mayo', 'Meath', 'Monaghan', 'Offaly', 'Roscommon', 'Sligo',
    'Tipperary', 'Waterford', 'Westmeath', 'Wexford', 'Wicklow',
  ],
  'm1-us-states-mno': [
    'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska',
    'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio',
    'Oklahoma', 'Oregon',
  ],
  'm1-eu-members': [
    'Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France',
    'Germany', 'Greece', 'Hungary', 'Ireland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg', 'Malta', 'Netherlands',
    'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden',
  ],
  'm1-greek-letters': [
    'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu',
    'Xi', 'Omicron', 'Pi', 'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega',
  ],
  'm1-first-20-elements': [
    'Hydrogen', 'Helium', 'Lithium', 'Beryllium', 'Boron', 'Carbon', 'Nitrogen', 'Oxygen', 'Fluorine', 'Neon',
    'Sodium', 'Magnesium', 'Aluminium', 'Silicon', 'Phosphorus', 'Sulfur', 'Chlorine', 'Argon', 'Potassium', 'Calcium',
  ],
  'm1-south-america': [
    'Argentina', 'Bolivia', 'Brazil', 'Chile', 'Colombia', 'Ecuador', 'Guyana', 'Paraguay', 'Peru', 'Suriname',
    'Uruguay', 'Venezuela',
  ],
  'm1-eu-capitals': [
    'Vienna', 'Brussels', 'Sofia', 'Zagreb', 'Nicosia', 'Prague', 'Copenhagen', 'Tallinn', 'Helsinki', 'Paris',
    'Berlin', 'Athens', 'Budapest', 'Dublin', 'Rome', 'Riga', 'Vilnius', 'Luxembourg', 'Valletta', 'Amsterdam',
    'Warsaw', 'Lisbon', 'Bucharest', 'Bratislava', 'Ljubljana', 'Madrid', 'Stockholm',
  ],
  'm1-eu-languages': [
    'Bulgarian', 'Croatian', 'Czech', 'Danish', 'Dutch', 'English', 'Estonian', 'Finnish', 'French', 'German',
    'Greek', 'Hungarian', 'Irish', 'Italian', 'Latvian', 'Lithuanian', 'Maltese', 'Polish', 'Portuguese', 'Romanian',
    'Slovak', 'Slovenian', 'Spanish', 'Swedish',
  ],
  'm1-soviet-republics': [
    'Armenia', 'Azerbaijan', 'Belarus', 'Estonia', 'Georgia', 'Kazakhstan', 'Kyrgyzstan', 'Latvia', 'Lithuania',
    'Moldova', 'Russia', 'Tajikistan', 'Turkmenistan', 'Ukraine', 'Uzbekistan',
  ],
};

const SIZES: Record<string, number> = {
  'm1-roi-counties': 26,
  'm1-us-states-mno': 19,
  'm1-eu-members': 27,
  'm1-greek-letters': 24,
  'm1-first-20-elements': 20,
  'm1-south-america': 12,
  'm1-eu-capitals': 27,
  'm1-eu-languages': 24,
  'm1-soviet-republics': 15,
};

const tierCounts = (id: string) => {
  const q = fixture.main.find((x) => x.id === id)!;
  const counts: Record<TierId, number> = { legendary: 0, rare: 0, uncommon: 0, common: 0, popular: 0 };
  for (const a of q.answers) counts[answerTier(q, a)]++;
  return counts;
};

describe('fixture structure (§6)', () => {
  it('AC26: fixture true; players 1000; integer counts ≥ 0; no duplicate forms; bunker questions single-answer and verified; xyzzy matches nothing; sampleScores 3–9 sum to 1000', () => {
    expect(fixture.fixture).toBe(true);
    expect(fixture._note).toMatch(/FIXTURE/);
    for (const q of fixture.main) {
      expect(q.players, q.id).toBe(1000);
      for (const a of q.answers) {
        expect(Number.isInteger(a.count), `${q.id} ${a.text}`).toBe(true);
        expect(a.count!).toBeGreaterThanOrEqual(0);
      }
    }
    for (const q of [...fixture.main, ...fixture.bunker]) {
      const forms = q.answers.flatMap(formsOf);
      expect(new Set(forms).size, q.id).toBe(forms.length);
      expect(matchAnswer(q.answers, 'xyzzy'), q.id).toBeNull();
    }
    expect(fixture.bunker.map((q) => [q.id, q.status, q.answers.map((a) => a.text)])).toEqual([
      ['m1-bunker-tungsten', 'verified', ['W']],
      ['m1-bunker-australia', 'verified', ['Canberra']],
      ['m1-bunker-hastings', 'verified', ['1066']],
      ['m1-bunker-potassium', 'verified', ['K']],
    ]);
    expect(Object.keys(fixture.sampleScores).sort()).toEqual(['3', '4', '5', '6', '7', '8', '9']);
    expect(Object.values(fixture.sampleScores).reduce((a, b) => a + b, 0)).toBe(1000);
    expect(fixture.sampleScores).toEqual({ 3: 60, 4: 210, 5: 290, 6: 220, 7: 110, 8: 70, 9: 40 });
  });

  it('§6.2: main questions in order, prompts exact, the draft at array index 2 and filtered out', () => {
    expect(fixture.main.map((q) => q.id)).toEqual([
      'm1-roi-counties',
      'm1-us-states-mno',
      'm1-draft-shakespeare',
      'm1-eu-members',
      'm1-greek-letters',
      'm1-first-20-elements',
      'm1-south-america',
      'm1-eu-capitals',
      'm1-eu-languages',
      'm1-soviet-republics',
    ]);
    expect(fixture.main[2].status).toBe('draft');
    expect(defaultBank.main.map((q) => q.id)).not.toContain('m1-draft-shakespeare');
    for (const q of verifiedMain) expect(q.prompt, q.id).toBe(PROMPTS[q.id]);
  });
});

describe('fixture spread (§6.1)', () => {
  it.each(verifiedMain.map((q) => [q.id, q] as const))('AC27: %s meets every spread rule', (id, q) => {
    const counts = q.answers.map((a) => a.count!);
    expect(q.answers.length).toBeGreaterThanOrEqual(12);
    expect(q.answers.length).toBeLessThanOrEqual(27);
    for (let i = 1; i < counts.length; i++) expect(counts[i], `${id} order at ${i}`).toBeLessThanOrEqual(counts[i - 1]);
    const sum = counts.reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThanOrEqual(850);
    expect(sum).toBeLessThanOrEqual(990);
    const t = tierCounts(id);
    expect(t.popular).toBe(1);
    expect(t.common).toBeGreaterThanOrEqual(1);
    expect(t.common).toBeLessThanOrEqual(2);
    expect(t.uncommon).toBeGreaterThanOrEqual(2);
    expect(t.uncommon).toBeLessThanOrEqual(5);
    expect(t.rare).toBeGreaterThanOrEqual(4);
    expect(t.legendary).toBeGreaterThanOrEqual(2);
    expect(t.legendary).toBeLessThanOrEqual(6);
    expect(4 * t.legendary).toBeLessThanOrEqual(q.answers.length);
    const top2 = counts[0] + counts[1];
    expect(top2).toBeGreaterThanOrEqual(550);
    expect(top2).toBeLessThanOrEqual(700);
  });
});

describe('fixture content (§6.3)', () => {
  it.each(verifiedMain.map((q) => [q.id, q] as const))('AC28: %s answers, order and counts equal §6.3', (id, q) => {
    expect(q.answers.map((a) => `${a.text} ${a.count}`).join(', ')).toBe(EXPECTED[id]);
  });

  it('AC28: the facts on Offaly, Omicron and Maltese are present', () => {
    const fact = (qid: string, text: string) => fixture.main.find((q) => q.id === qid)!.answers.find((a) => a.text === text)!.fact;
    expect(fact('m1-roi-counties', 'Offaly')).toBe("Offaly was known as King's County until 1922.");
    expect(fact('m1-greek-letters', 'Omicron')).toBe('Omicron means "little O" in Greek.');
    expect(fact('m1-eu-languages', 'Maltese')).toBe("Maltese is the only Semitic language among the EU's official languages.");
  });

  it.each(verifiedMain.map((q) => [q.id, q] as const))('%s matches its independently typed closed set exactly', (id, q) => {
    expect(REFERENCE[id].length).toBe(SIZES[id]);
    expect(q.answers.map((a) => a.text).sort()).toEqual([...REFERENCE[id]].sort());
  });

  it('§6.3 aliases are accepted and score with the canonical answer', () => {
    const byId = Object.fromEntries(fixture.main.map((q) => [q.id, q]));
    const cases: [string, string, string][] = [
      ['m1-roi-counties', 'Laoighis', 'Laois'],
      ['m1-roi-counties', 'Leix', 'Laois'],
      ['m1-roi-counties', "Queen's County", 'Laois'],
      ['m1-roi-counties', "King's County", 'Offaly'],
      ['m1-eu-members', 'Czech Republic', 'Czechia'],
      ['m1-eu-members', 'Holland', 'Netherlands'],
      ['m1-eu-members', 'The Netherlands', 'Netherlands'],
      ['m1-eu-members', 'Republic of Ireland', 'Ireland'],
      ['m1-eu-members', 'Eire', 'Ireland'],
      ['m1-greek-letters', 'My', 'Mu'],
      ['m1-greek-letters', 'Ny', 'Nu'],
      ['m1-greek-letters', 'Ksi', 'Xi'],
      ['m1-greek-letters', 'Ypsilon', 'Upsilon'],
      ['m1-greek-letters', 'Khi', 'Chi'],
      ['m1-first-20-elements', 'Aluminum', 'Aluminium'],
      ['m1-first-20-elements', 'Sulphur', 'Sulfur'],
      ['m1-south-america', 'Brasil', 'Brazil'],
      ['m1-eu-capitals', 'Luxembourg City', 'Luxembourg'],
      ['m1-eu-languages', 'Irish Gaelic', 'Irish'],
      ['m1-eu-languages', 'Gaeilge', 'Irish'],
      ['m1-eu-languages', 'Slovene', 'Slovenian'],
      ['m1-soviet-republics', 'Russian Federation', 'Russia'],
      ['m1-soviet-republics', 'Byelorussia', 'Belarus'],
      ['m1-soviet-republics', 'Belorussia', 'Belarus'],
      ['m1-soviet-republics', 'Moldavia', 'Moldova'],
      ['m1-soviet-republics', 'Kirghizia', 'Kyrgyzstan'],
    ];
    for (const [id, input, canonical] of cases) {
      expect(matchAnswer(byId[id].answers, input)?.text, `${id}: ${input}`).toBe(canonical);
    }
  });

  it('AC87: no prompt contains its own answers', () => {
    // Owner rule 2026-12-07 (CLAUDE.md): no accepted answer or alias may appear in its own
    // question's prompt as a whole word, ignoring case and accents, brackets and examples included.
    const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const all = [...fixture.main, ...fixture.bunker];
    expect(all.length).toBe(14); // 9 verified + 1 draft main, 4 bunker
    for (const q of all) {
      const prompt = normalise(q.prompt);
      for (const a of q.answers) {
        for (const form of formsOf(a)) {
          const whole = new RegExp(`(^|[^\\p{L}\\p{N}])${escape(form)}($|[^\\p{L}\\p{N}])`, 'u');
          expect(whole.test(prompt), `${q.id}: prompt contains "${form}"`).toBe(false);
        }
      }
    }
    // The check itself catches the leak the owner found.
    const leaked = normalise('Name one of the first 20 chemical elements (hydrogen to calcium).');
    expect(/(^|[^\p{L}\p{N}])hydrogen($|[^\p{L}\p{N}])/u.test(leaked)).toBe(true);
  });

  it('every fact is a single sentence', () => {
    for (const q of fixture.main) {
      for (const a of q.answers) {
        if (a.fact === undefined) continue;
        expect(a.fact, a.text).toMatch(/^[A-Z][^]*\.$/);
        expect(normalise(a.fact).split('. ').length, a.text).toBe(1);
      }
    }
  });
});
