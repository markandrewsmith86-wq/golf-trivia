import { describe, expect, it } from 'vitest';
import { formsOf, matchAnswer } from './match';
import { answersOfTier, defaultBank, fixture } from './questions';
import { TIERS } from './rules';

const verifiedMain = fixture.main.filter((q) => q.status === 'verified');

describe('question fixture (§6)', () => {
  it('AC21: is marked as a fixture', () => {
    expect(fixture.fixture).toBe(true);
    expect(fixture._note).toMatch(/FIXTURE/);
  });

  it('§6.1: main questions are in the specified order, with the draft at index 2', () => {
    expect(fixture.main.map((q) => q.id)).toEqual([
      'm1-ireland-counties',
      'm1-us-states',
      'm1-draft-shakespeare',
      'm1-eu-members',
      'm1-greek-letters',
      'm1-first-20-elements',
      'm1-african-countries',
      'm1-eu-capitals',
      'm1-us-state-capitals',
    ]);
    expect(fixture.main[2].status).toBe('draft');
  });

  it.each(verifiedMain.map((q) => [q.id, q] as const))(
    'AC21: %s has >= 15 answers, players 1000, integer counts >= 0 summing <= players',
    (_id, q) => {
      expect(q.answers.length).toBeGreaterThanOrEqual(15);
      expect(q.players).toBe(1000);
      let sum = 0;
      for (const a of q.answers) {
        expect(Number.isInteger(a.count), a.text).toBe(true);
        expect(a.count!).toBeGreaterThanOrEqual(0);
        sum += a.count!;
      }
      expect(sum).toBeLessThanOrEqual(q.players);
    },
  );

  it.each(verifiedMain.map((q) => [q.id, q] as const))('AC21: %s has at least one answer in each tier', (_id, q) => {
    for (const tier of TIERS) expect(answersOfTier(q, tier).length, tier).toBeGreaterThanOrEqual(1);
  });

  it.each([...fixture.main, ...fixture.bunker].map((q) => [q.id, q] as const))(
    'AC21: %s has no duplicate normalised answer or alias',
    (_id, q) => {
      const forms = q.answers.flatMap(formsOf);
      expect(new Set(forms).size).toBe(forms.length);
    },
  );

  it('AC21: every bunker question is verified with exactly one answer, in the specified order', () => {
    expect(fixture.bunker.map((q) => [q.id, q.answers.map((a) => a.text)])).toEqual([
      ['m1-bunker-tungsten', ['W']],
      ['m1-bunker-australia', ['Canberra']],
      ['m1-bunker-hastings', ['1066']],
      ['m1-bunker-potassium', ['K']],
    ]);
    for (const q of fixture.bunker) expect(q.status).toBe('verified');
  });

  it('AC21: the wrong-answer sentinel "xyzzy" matches nothing', () => {
    for (const q of [...fixture.main, ...fixture.bunker]) expect(matchAnswer(q.answers, 'xyzzy'), q.id).toBeNull();
  });

  it('draft questions are filtered out of the served bank', () => {
    expect(defaultBank.main.every((q) => q.status === 'verified')).toBe(true);
    expect(defaultBank.main.map((q) => q.id)).not.toContain('m1-draft-shakespeare');
  });
});

/**
 * Factual completeness: each closed set is compared against an independently typed reference
 * list, so a missing, extra or misspelt canonical answer fails the build.
 */
const REFERENCE: Record<string, string[]> = {
  'm1-ireland-counties': [
    'Antrim', 'Armagh', 'Carlow', 'Cavan', 'Clare', 'Cork', 'Donegal', 'Down', 'Dublin', 'Fermanagh', 'Galway',
    'Kerry', 'Kildare', 'Kilkenny', 'Laois', 'Leitrim', 'Limerick', 'Londonderry', 'Longford', 'Louth', 'Mayo',
    'Meath', 'Monaghan', 'Offaly', 'Roscommon', 'Sligo', 'Tipperary', 'Tyrone', 'Waterford', 'Westmeath', 'Wexford',
    'Wicklow',
  ],
  'm1-us-states': [
    'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida',
    'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
    'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada',
    'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma',
    'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah',
    'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming',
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
  'm1-african-countries': [
    'Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cameroon',
    'Central African Republic', 'Chad', 'Comoros', 'Democratic Republic of the Congo', 'Republic of the Congo',
    "Côte d'Ivoire", 'Djibouti', 'Egypt', 'Equatorial Guinea', 'Eritrea', 'Eswatini', 'Ethiopia', 'Gabon', 'Gambia',
    'Ghana', 'Guinea', 'Guinea-Bissau', 'Kenya', 'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi', 'Mali',
    'Mauritania', 'Mauritius', 'Morocco', 'Mozambique', 'Namibia', 'Niger', 'Nigeria', 'Rwanda',
    'São Tomé and Príncipe', 'Senegal', 'Seychelles', 'Sierra Leone', 'Somalia', 'South Africa', 'South Sudan',
    'Sudan', 'Tanzania', 'Togo', 'Tunisia', 'Uganda', 'Zambia', 'Zimbabwe',
  ],
  'm1-eu-capitals': [
    'Vienna', 'Brussels', 'Sofia', 'Zagreb', 'Nicosia', 'Prague', 'Copenhagen', 'Tallinn', 'Helsinki', 'Paris',
    'Berlin', 'Athens', 'Budapest', 'Dublin', 'Rome', 'Riga', 'Vilnius', 'Luxembourg', 'Valletta', 'Amsterdam',
    'Warsaw', 'Lisbon', 'Bucharest', 'Bratislava', 'Ljubljana', 'Madrid', 'Stockholm',
  ],
  'm1-us-state-capitals': [
    'Montgomery', 'Juneau', 'Phoenix', 'Little Rock', 'Sacramento', 'Denver', 'Hartford', 'Dover', 'Tallahassee',
    'Atlanta', 'Honolulu', 'Boise', 'Springfield', 'Indianapolis', 'Des Moines', 'Topeka', 'Frankfort', 'Baton Rouge',
    'Augusta', 'Annapolis', 'Boston', 'Lansing', 'Saint Paul', 'Jackson', 'Jefferson City', 'Helena', 'Lincoln',
    'Carson City', 'Concord', 'Trenton', 'Santa Fe', 'Albany', 'Raleigh', 'Bismarck', 'Columbus', 'Oklahoma City',
    'Salem', 'Harrisburg', 'Providence', 'Columbia', 'Pierre', 'Nashville', 'Austin', 'Salt Lake City', 'Montpelier',
    'Richmond', 'Olympia', 'Charleston', 'Madison', 'Cheyenne',
  ],
};

const EXPECTED_SIZE: Record<string, number> = {
  'm1-ireland-counties': 32,
  'm1-us-states': 50,
  'm1-eu-members': 27,
  'm1-greek-letters': 24,
  'm1-first-20-elements': 20,
  'm1-african-countries': 54,
  'm1-eu-capitals': 27,
  'm1-us-state-capitals': 50,
};

describe('fixture factual completeness (§6.1 closed sets)', () => {
  it.each(verifiedMain.map((q) => [q.id, q] as const))('%s matches its reference set exactly', (id, q) => {
    const ref = REFERENCE[id];
    expect(ref, `no reference list for ${id}`).toBeDefined();
    expect(ref.length).toBe(EXPECTED_SIZE[id]);
    expect(q.answers.map((a) => a.text).sort()).toEqual([...ref].sort());
  });

  it('required aliases from §6.1 are accepted', () => {
    const byId = Object.fromEntries(fixture.main.map((q) => [q.id, q]));
    const expectMatch = (id: string, input: string, canonical: string) =>
      expect(matchAnswer(byId[id].answers, input)?.text, `${id}: ${input}`).toBe(canonical);
    expectMatch('m1-ireland-counties', 'Derry', 'Londonderry');
    expectMatch('m1-ireland-counties', 'Laoighis', 'Laois');
    expectMatch('m1-ireland-counties', 'Leix', 'Laois');
    expectMatch('m1-ireland-counties', "King's County", 'Offaly');
    expectMatch('m1-eu-members', 'Czech Republic', 'Czechia');
    expectMatch('m1-eu-members', 'Holland', 'Netherlands');
    expectMatch('m1-eu-members', 'The Netherlands', 'Netherlands');
    for (const [input, canonical] of [
      ['My', 'Mu'],
      ['Ny', 'Nu'],
      ['Ksi', 'Xi'],
      ['Ypsilon', 'Upsilon'],
      ['Khi', 'Chi'],
    ]) {
      expectMatch('m1-greek-letters', input, canonical);
    }
    expectMatch('m1-first-20-elements', 'Aluminum', 'Aluminium');
    expectMatch('m1-first-20-elements', 'Sulphur', 'Sulfur');
    expectMatch('m1-first-20-elements', 'Sulfur', 'Sulfur');
    expectMatch('m1-african-countries', 'Ivory Coast', "Côte d'Ivoire");
    expectMatch('m1-african-countries', "Cote d'Ivoire", "Côte d'Ivoire");
    expectMatch('m1-african-countries', 'Cape Verde', 'Cabo Verde');
    expectMatch('m1-african-countries', 'Cabo Verde', 'Cabo Verde');
    expectMatch('m1-african-countries', 'Swaziland', 'Eswatini');
    expectMatch('m1-african-countries', 'DRC', 'Democratic Republic of the Congo');
    expectMatch('m1-african-countries', 'Sao Tome and Principe', 'São Tomé and Príncipe');
  });
});
