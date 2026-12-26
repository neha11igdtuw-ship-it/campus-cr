/**
 * IGDTUW CSE Department, B.Tech timetable, Odd Semester Aug 2026 (w.e.f. 03/08/2026).
 * Source: "Updated Time Table for B.Tech CSE Academic session 2026-2027", uploaded 13-08-2026,
 * https://www.igdtuw.ac.in/academics/time-tables
 *
 * Transcribed by hand from the PDF. Conventions:
 * - 'HOME' = the section's room printed at the top of its page. Theory classes with no room
 *   in the cell are placed there.
 * - Lab rooms come from the cell, or else from the subject legend under the grid.
 * - Rooms the timetable does not give are left empty with a note, never guessed.
 * - 7th semester pages say "Online" where the room goes, so all their classes are online.
 * - Interdisciplinary subjects with no room in the cell get "Room not given".
 */

export const SOURCE = 'IGDTUW CSE timetable, Odd Sem Aug 2026 (w.e.f. 03/08/2026)';

export const ROOMS = [
  { name: 'E-311', building: 'CSE Department', capacity: 70 },
  { name: 'E-312', building: 'CSE Department', capacity: 70 },
  { name: 'E-108B', building: 'CSE Department', capacity: 70 },
  { name: 'E-310', building: 'CSE Department', capacity: 70 },
  { name: 'E-306', building: 'CSE Department', capacity: 70 },
  { name: 'E-206', building: 'CSE Department', capacity: 70 },
  { name: 'ML & DL Lab', building: 'CSE Labs', capacity: 35 },
  { name: 'DIC Lab', building: 'CSE Labs', capacity: 35 },
  { name: 'Networking Lab', building: 'CSE Labs', capacity: 35 },
  { name: 'DBMS Lab', building: 'CSE Labs', capacity: 35 },
];
export const CAPACITY_NOTE = 'Room capacities are not published; 70 / 35 are placeholders.';

export const SECTIONS = [
  { name: 'CSE 3rd Sem · CSE1', home: 'E-311' },
  { name: 'CSE 3rd Sem · CSE2', home: 'E-311' },
  { name: 'CSE 3rd Sem · CSE3', home: 'E-312' },
  { name: 'CSE 5th Sem · CSE1', home: 'E-108B' },
  { name: 'CSE 5th Sem · CSE2', home: 'E-108B' },
  { name: 'CSE 5th Sem · CSE3', home: 'E-312' },
  { name: 'CSE 7th Sem · CSE1', home: null },
  { name: 'CSE 7th Sem · CSE2', home: null },
  { name: 'CSE 7th Sem · CSE3', home: null },
  { name: 'MAC 3rd Sem', home: 'E-206' },
] as { name: string; home: string | null }[];

const S3 = {
  DM: 'Discrete Mathematics (BAS 201)', SW: 'Software Engineering (BIT 205)',
  DAA: 'Design & Analysis of Algorithms (BCS 201)', OM: 'Operation Management (BMA 215)',
  IKS: 'Indian Knowledge System (AEC 201)', IOT: 'Introduction to IoT (BCS 202)',
};
const S5 = {
  TOC: 'Theory of Computation (BCS 301)', OOP: 'Object-Oriented Programming (BIT 202)',
  AI: 'Artificial Intelligence (BAI-202)', EL: 'HCI / Cryptography elective (BCS 303 / BIT-319)',
  DMG: 'Disaster Management (AEC-301)', CC: 'Cloud Computing Systems & Applications (BCS-304)',
};
const MAC = {
  DS: 'Discrete Structures (BAS 201)', SW: 'Software Engineering (BIT 205)', DSA: 'Data Structures (BCS 103)',
  OOP: 'Object Oriented Programming (BIT 202)', IKS: 'Indian Knowledge System (AEC 201)', IOT: 'Introduction to IoT (BCS 206)',
};
const S7 = {
  MC: 'Mobile Computing (BIT 401)', ML: 'Machine Learning (BCS 401)', EC: 'E-Commerce (BIT-417)',
  KE: 'Knowledge Engineering (BCS-405)', CY: 'Cybersecurity (BIT 419)',
  EL: 'E-Commerce / Cybersecurity elective (BIT-417 / BIT 419)',
};
const lab = (s: string) => s.replace(/ \(/, ' Lab (');
const ELECTIVE_ROOMS = ['E-310', 'E-108B', 'E-306'];
const OM_NOTE = 'Room not given (interdisciplinary)';
const EL_NOTE = 'Room not given';

export type Row = {
  section: string; day: number; start: number; end: number; subject: string;
  mode: 'offline' | 'online'; rooms: string[]; batch?: string; faculty?: string; note?: string;
};

// day: 1 = Monday ... 5 = Friday. start/end: 24h hour.
type Cell = [day: number, start: number, end: number, subject: string, rooms: string[] | 'HOME' | 'ONLINE', batch?: string, faculty?: string, note?: string];

const H = 'HOME' as const;
const O = 'ONLINE' as const;
const raw: Record<string, Cell[]> = {
  'CSE 3rd Sem · CSE1': [
    [1, 11, 13, S3.DAA, H, , 'Prof. Seeja K.R.'],
    [1, 14, 15, S3.DM, H, , 'Dr. Vijay Kumar Yadav'],
    [1, 15, 17, S3.OM, [], , 'Mr. Ankit Bansal', OM_NOTE],
    [2, 9, 11, lab(S3.IOT), ['ML & DL Lab'], 'A1', 'Prof. SRN Reddy'],
    [2, 11, 13, S3.SW, H, , 'Mr. Indra Thanaya'],
    [2, 13, 15, lab(S3.IOT), ['DIC Lab'], 'B1', 'Prof. SRN Reddy'],
    [2, 13, 15, lab(S3.DAA), ['Networking Lab'], 'A1', 'Prof. Seeja K.R.'],
    [2, 15, 17, S3.OM, [], , 'Mr. Ankit Bansal', OM_NOTE],
    [3, 9, 11, lab(S3.IOT), ['E-310'], 'A1 + B1', 'Ms. Megha / GS Namrata'],
    [3, 11, 13, lab(S3.DAA), ['Networking Lab'], 'B1', 'Prof. Seeja K.R.'],
    [3, 11, 13, lab(S3.SW), ['ML & DL Lab'], 'A1', 'Mr. Indra Thanaya'],
    [3, 13, 14, S3.SW, H, , 'Mr. Indra Thanaya'],
    [3, 15, 16, S3.IOT, H, , 'Prof. SRN Reddy'],
    [5, 9, 11, S3.IKS, H, , 'Guest Faculty'],
    [5, 11, 13, lab(S3.SW), ['ML & DL Lab'], 'B1', 'Mr. Indra Thanaya'],
    [5, 14, 15, S3.DAA, H, , 'Prof. Seeja K.R.'],
    [5, 15, 17, S3.DM, H, , 'Dr. Vijay Kumar Yadav'],
  ],
  'CSE 3rd Sem · CSE2': [
    [1, 9, 11, S3.OM, [], , 'Mr. Ankit Bansal', OM_NOTE],
    [1, 11, 13, lab(S3.IOT), ['Networking Lab'], 'A2', 'Ms. Deepika'],
    [1, 11, 13, lab(S3.DAA), ['ML & DL Lab'], 'B2', 'Ms. Sapna Vats (JRF)'],
    [1, 13, 14, S3.DM, H, , 'Dr. Vijay Kumar Yadav'],
    [2, 9, 11, lab(S3.IOT), ['E-310'], 'A2 + B2', 'Ms. Deepika'],
    [2, 12, 13, S3.DAA, ['E-310'], , 'Ms. Sapna Vats (JRF)'],
    [2, 13, 15, S3.OM, [], , 'Mr. Ankit Bansal', OM_NOTE],
    [2, 15, 17, lab(S3.SW), ['DIC Lab'], 'B2', 'Ms. Shruty (JRF)'],
    [2, 15, 17, lab(S3.DAA), ['ML & DL Lab'], 'A2', 'Ms. Sapna Vats (JRF)'],
    [3, 10, 11, S3.IOT, H, , 'Prof. Reddy'],
    [3, 11, 13, S3.DM, H, , 'Dr. Vijay Kumar Yadav'],
    [3, 14, 15, S3.SW, H, , 'Ms. Shruty (JRF)'],
    [4, 9, 11, S3.DAA, H, , 'Ms. Sapna Vats (JRF)'],
    [4, 11, 13, lab(S3.IOT), ['DIC Lab'], 'B2', 'Ms. Deepika'],
    [4, 11, 13, lab(S3.SW), ['DBMS Lab'], 'A2', 'Ms. Shruty (JRF)'],
    [4, 13, 15, S3.SW, H, , 'Ms. Shruty (JRF)'],
    [4, 15, 17, S3.IKS, H, , 'Guest Faculty'],
  ],
  'CSE 3rd Sem · CSE3': [
    [1, 9, 11, lab(S3.IOT), ['E-312'], 'A3 + B3', 'Ms. Megha / GS Namrata'],
    [1, 11, 13, S3.OM, ['E-310'], , 'Mr. Sachin'],
    [1, 13, 15, lab(S3.SW), ['DBMS Lab'], 'A3', 'GS Bhawna'],
    [1, 13, 15, lab(S3.IOT), ['DIC Lab'], 'B3', 'Ms. Megha'],
    [1, 15, 16, S3.IOT, H, , 'Prof. Reddy'],
    [2, 11, 13, S3.OM, [], , 'Mr. Sachin', OM_NOTE],
    [2, 13, 14, S3.DAA, H, , 'Ms. Pushpanjali'],
    [2, 14, 15, S3.DM, H, , 'Ms. Aditi'],
    [2, 15, 17, S3.SW, H, , 'Ms. Pushpanjali'],
    [3, 9, 11, lab(S3.DAA), ['DIC Lab'], 'A3', 'Ms. Pushpanjali'],
    [3, 9, 11, lab(S3.SW), ['DBMS Lab'], 'B3', 'GS Bhawna'],
    [3, 11, 13, S3.DM, H, , 'Ms. Aditi'],
    [3, 14, 15, S3.SW, H, , 'Ms. Pushpanjali'],
    [3, 15, 17, lab(S3.DAA), ['Networking Lab'], 'B3', 'Ms. Pushpanjali'],
    [5, 9, 11, S3.IKS, H, , 'Guest Faculty'],
    [5, 11, 13, S3.DAA, ['E-310'], , 'Ms. Pushpanjali'],
    [5, 13, 15, lab(S3.IOT), ['ML & DL Lab'], 'A3', 'Ms. Megha'],
  ],
  'CSE 5th Sem · CSE1': [
    [1, 9, 11, S5.TOC, H, , 'Dr. Ravinder M.'],
    [1, 11, 13, lab(S5.CC), ['DIC Lab'], 'A1', 'Ms. Apoorva'],
    [1, 13, 15, lab(S5.OOP), ['ML & DL Lab'], 'A1', 'Prof. Vibha Pratap'],
    [1, 13, 15, lab(S5.CC), ['Networking Lab'], 'B1', 'Ms. Apoorva'],
    [1, 15, 16, S5.OOP, H, , 'Prof. Vibha Pratap'],
    [1, 16, 17, S5.CC, H, , 'Ms. Apoorva'],
    [2, 11, 13, S5.OOP, H, , 'Prof. Vibha Pratap'],
    [2, 13, 15, S5.AI, H, , 'Ms. Bhawna Jain'],
    [2, 16, 17, S5.EL, ELECTIVE_ROOMS, , 'Dr. Nazme / Dr. Vijay / Ms. Karuna'],
    [3, 9, 11, lab(S5.AI), ['DIC Lab'], 'B1', 'Ms. Bhawna Jain'],
    [3, 12, 13, S5.AI, H, , 'Ms. Bhawna Jain'],
    [3, 13, 15, lab(S5.AI), ['Networking Lab'], 'A1', 'Ms. Bhawna Jain'],
    [3, 13, 15, lab(S5.OOP), ['ML & DL Lab'], 'B1', 'Prof. Vibha Pratap'],
    [3, 15, 17, lab(S5.EL), ELECTIVE_ROOMS, , 'Dr. Nazme / Dr. Vijay / Ms. Karuna'],
    [4, 9, 11, S5.EL, [], , 'Dr. Nazme / Dr. Vijay / Ms. Karuna', EL_NOTE],
    [4, 11, 13, S5.TOC, H, , 'Dr. Ravinder M.'],
    // Legend gives B1 = Networking Lab; A1's room here is the remaining one (ML & DL), faculty not stated for this slot.
    [4, 13, 15, lab(S5.CC), ['ML & DL Lab'], 'A1'],
    [4, 13, 15, lab(S5.CC), ['Networking Lab'], 'B1'],
    [4, 15, 17, S5.DMG, H, , 'Guest Faculty'],
  ],
  'CSE 5th Sem · CSE2': [
    [1, 11, 13, S5.OOP, H, , 'Dr. Abhishek'],
    [1, 13, 15, S5.DMG, H, , 'Guest Faculty'],
    [1, 15, 17, lab(S5.CC), ['E-310'], 'A2 + B2', 'GS Gunjan Upadhyay'],
    [2, 9, 11, S5.TOC, H, , 'Dr. Ravinder M.'],
    [2, 11, 13, lab(S5.AI), ['ML & DL Lab'], 'A2', 'Ms. Bhawna Jain'],
    [2, 11, 13, lab(S5.OOP), ['DIC Lab'], 'B2', 'GS Soumya Dantre'],
    [2, 13, 14, S5.OOP, ['E-310'], , 'Dr. Abhishek'],
    [2, 14, 15, S5.CC, ['E-310'], , 'Ms. Apoorva'],
    [2, 15, 16, S5.AI, H, , 'Ms. Bhawna Jain'],
    [2, 16, 17, S5.EL, ELECTIVE_ROOMS, , 'Dr. Nazme / Dr. Vijay / Ms. Karuna'],
    [3, 9, 11, lab(S5.CC), ['ML & DL Lab'], 'B2', 'GS Madeeha Ruhi'],
    [3, 11, 13, lab(S5.CC), ['DIC Lab'], 'A2', 'GS Madeeha Ruhi'],
    [3, 13, 15, S5.TOC, H, , 'Dr. Ravinder M.'],
    [3, 15, 17, lab(S5.EL), ELECTIVE_ROOMS, , 'Dr. Nazme / Dr. Vijay / Ms. Karuna'],
    [4, 9, 11, S5.EL, [], , 'Dr. Nazme / Dr. Vijay / Ms. Karuna', EL_NOTE],
    [4, 11, 13, lab(S5.OOP), ['Networking Lab'], 'A2', 'GS Soumya Dantre'],
    [4, 13, 15, S5.AI, H, , 'Ms. Bhawna Jain'],
    [4, 15, 17, lab(S5.AI), ['DBMS Lab'], 'B2', 'Ms. Bhawna Jain'],
  ],
  'CSE 5th Sem · CSE3': [
    [1, 9, 11, lab(S5.CC), ['E-310'], 'A3 + B3', 'GS Mansi Katiyar'],
    [1, 11, 13, S5.AI, H, , 'Prof. Tayal'],
    [1, 13, 15, S5.TOC, H, , 'Dr. Ravinder M.'],
    [2, 10, 11, S5.CC, H, , 'Ms. Apoorva'],
    [2, 11, 13, lab(S5.OOP), ['Networking Lab'], 'A3', 'Ms. Bhanupriya'],
    [2, 11, 13, lab(S5.AI), ['DBMS Lab'], 'B3', 'Prof. Tayal'],
    [2, 15, 16, S5.OOP, ['E-310'], , 'Ms. Bhanupriya'],
    [2, 16, 17, S5.EL, ELECTIVE_ROOMS, , 'Dr. Nazme / Dr. Vijay / Ms. Karuna'],
    [3, 9, 11, S5.DMG, H, , 'Guest Faculty'],
    [3, 11, 13, S5.OOP, ['E-310'], , 'Ms. Bhanupriya'],
    [3, 13, 15, lab(S5.CC), ['E-310'], 'A3 + B3', 'GS Mansi Katiyar'],
    [3, 15, 17, lab(S5.EL), ELECTIVE_ROOMS, , 'Dr. Nazme / Dr. Vijay / Ms. Karuna'],
    [4, 9, 11, S5.EL, [], , 'Dr. Nazme / Dr. Vijay / Ms. Karuna', EL_NOTE],
    [4, 12, 13, S5.AI, H, , 'Prof. Tayal'],
    [4, 13, 15, S5.TOC, H, , 'Dr. Ravinder M.'],
    [4, 15, 17, lab(S5.OOP), ['Networking Lab'], 'B3', 'Ms. Bhanupriya'],
    [4, 15, 17, lab(S5.AI), ['ML & DL Lab'], 'A3', 'Prof. Tayal'],
  ],
  'MAC 3rd Sem': [
    [1, 9, 11, lab(MAC.IOT), ['DBMS Lab'], 'M2', 'Ms. Tamal'],
    [1, 12, 14, MAC.DS, H, , 'Ms. Rishika'],
    [1, 15, 17, lab(MAC.IOT), ['DIC Lab'], 'M1', 'Ms. Tamal'],
    [2, 9, 11, MAC.OOP, [], , 'Dr. Manisha Rajoria', OM_NOTE],
    [2, 12, 13, MAC.IOT, H, , 'Prof. Reddy'],
    [2, 13, 15, MAC.DSA, H, , 'Prof. Jha'],
    [2, 15, 16, MAC.DS, H, , 'Ms. Rishika'],
    [3, 9, 11, MAC.IKS, H, , 'Guest Faculty'],
    [3, 13, 14, MAC.DSA, H, , 'Prof. Jha'],
    [3, 14, 15, MAC.SW, H, , 'Dr. Abhishek'],
    [3, 15, 17, lab(MAC.DSA), ['DIC Lab'], 'M1', 'Prof. Jha'],
    [4, 9, 11, lab(MAC.IOT), ['DBMS Lab'], 'M1', 'Ms. Tamal'],
    [4, 9, 11, lab(MAC.OOP), ['ML & DL Lab'], 'M2', 'GS Musarrat Afreen'],
    [4, 11, 13, lab(MAC.IOT), ['ML & DL Lab'], 'M2', 'Ms. Tamal'],
    [4, 14, 15, MAC.OOP, [], , 'Dr. Manisha Rajoria', OM_NOTE],
    [4, 15, 17, MAC.SW, H, , 'Dr. Abhishek'],
    [5, 9, 11, lab(MAC.SW), ['DIC Lab'], 'M1', 'Dr. Abhishek'],
    [5, 11, 13, lab(MAC.OOP), ['Networking Lab'], 'M1', 'GS Musarrat Afreen'],
    [5, 13, 15, lab(MAC.SW), ['DIC Lab'], 'M2', 'Dr. Abhishek'],
    [5, 15, 17, lab(MAC.DSA), ['DIC Lab'], 'M2', 'Prof. Jha'],
  ],
  'CSE 7th Sem · CSE1': [
    [1, 11, 13, S7.MC, O, , 'Ms. Karuna'],
    [1, 14, 15, S7.EC, O, , 'Ms. Rishika'],
    [1, 15, 17, lab(S7.EC), O, 'A1', 'Ms. Rishika'],
    [1, 15, 17, lab(S7.KE), O, 'B1', 'Mr. Indra'],
    [2, 9, 11, S7.EL, O, , 'Ms. Rishika / Ms. Aditi'],
    [2, 11, 12, S7.ML, O, , 'Dr. Nazme'],
    [2, 12, 13, S7.MC, O, , 'Ms. Karuna'],
    [2, 13, 15, lab(S7.ML), O, 'A1', 'Dr. Nazme'],
    [2, 13, 15, lab(S7.EC), O, 'B1', 'Ms. Rishika'],
    [3, 9, 11, lab(S7.MC), O, 'B1', 'Ms. Karuna'],
    [3, 11, 13, S7.ML, O, , 'Dr. Nazme'],
    [3, 14, 15, S7.KE, O, , 'Mr. Indra'],
    [4, 11, 13, lab(S7.ML), O, 'B1', 'Dr. Nazme'],
    [4, 11, 13, lab(S7.KE), O, 'A1', 'Mr. Indra'],
    [4, 13, 15, S7.CY, O, , 'Ms. Aditi'],
    [4, 15, 17, lab(S7.MC), O, 'A1', 'Ms. Karuna'],
    [5, 15, 17, S7.KE, O, , 'Mr. Indra'],
  ],
  'CSE 7th Sem · CSE2': [
    [1, 9, 11, lab(S7.EC), O, 'B2', 'Ms. Shilpi'],
    [1, 9, 11, lab(S7.KE), O, 'A2', 'GS Kriti Naren'],
    [1, 11, 13, S7.MC, O, , 'Ms. Karuna'],
    [1, 14, 15, S7.EC, O, , 'Ms. Rishika'],
    [1, 15, 17, lab(S7.ML), O, 'A2', 'Dr. Ravinder'],
    [1, 15, 17, lab(S7.MC), O, 'B2', 'Dr. Vijay'],
    [2, 9, 11, S7.EL, O, , 'Ms. Rishika / Ms. Aditi'],
    [2, 11, 12, S7.ML, O, , 'Dr. Nazme'],
    [2, 12, 13, S7.MC, O, , 'Ms. Karuna'],
    [2, 13, 15, lab(S7.ML), O, 'B2', 'Dr. Ravinder'],
    [2, 13, 15, lab(S7.MC), O, 'A2', 'Dr. Vijay'],
    [3, 11, 13, S7.ML, O, , 'Dr. Nazme'],
    [3, 14, 15, S7.KE, O, , 'Mr. Indra'],
    [3, 15, 17, lab(S7.EC), O, 'A2', 'Ms. Bhawna Jain'],
    [3, 15, 17, lab(S7.KE), O, 'B2', 'GS Kriti Naren'],
    [4, 13, 15, S7.CY, O, , 'Ms. Aditi'],
    [5, 15, 17, S7.KE, O, , 'Mr. Indra'],
  ],
  'CSE 7th Sem · CSE3': [
    [1, 9, 11, lab(S7.EC), O, 'A3', 'GS Mohini Pandey'],
    [1, 9, 11, lab(S7.KE), O, 'B3', 'GS Nityaa Sinha'],
    [1, 11, 13, S7.MC, O, , 'Ms. Karuna'],
    [1, 14, 15, S7.EC, O, , 'Ms. Rishika'],
    [2, 9, 11, S7.EL, O, , 'Ms. Rishika / Ms. Aditi Sabharwal'],
    [2, 11, 12, S7.ML, O, , 'Dr. Nazme'],
    [2, 12, 13, S7.MC, O, , 'Ms. Karuna'],
    [2, 13, 15, lab(S7.MC), O, 'A3', 'Ms. Karuna'],
    [2, 15, 17, lab(S7.ML), O, 'B3', 'Prof. Jha'],
    [2, 15, 17, lab(S7.KE), O, 'A3', 'Ms. Aditi Sabharwal'],
    [3, 11, 13, S7.ML, O, , 'Dr. Nazme'],
    [3, 14, 15, S7.KE, O, , 'Mr. Indra'],
    [3, 15, 17, lab(S7.EC), O, 'B3', 'GS Mohini Pandey'],
    [4, 11, 13, lab(S7.MC), O, 'B3', 'Ms. Karuna'],
    [4, 13, 15, S7.CY, O, , 'Ms. Aditi Sabharwal'],
    [5, 13, 15, lab(S7.ML), O, 'A3', 'Prof. Tayal'],
    [5, 15, 17, S7.KE, O, , 'Mr. Indra'],
  ],
};

export const TIMETABLE: Row[] = Object.entries(raw).flatMap(([section, cells]) => {
  const home = SECTIONS.find((s) => s.name === section)!.home;
  return cells.map(([day, start, end, subject, rooms, batch, faculty, note]): Row => {
    if (rooms === 'HOME' && !home) throw new Error(`${section} has no home room`);
    return {
      section, day, start, end, subject, batch, faculty, note,
      mode: rooms === 'ONLINE' ? 'online' : 'offline',
      rooms: rooms === 'HOME' ? [home!] : rooms === 'ONLINE' ? [] : rooms,
    };
  });
});
