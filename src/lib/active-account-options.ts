import { BANK_ALIASES, dg, isDailyTab } from "./ledger";

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
const regexEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Keep formula bank normalization in the same priority order as the app. */
function bank(expr: string) {
  return Object.entries(BANK_ALIASES).reduceRight(
    (rest, [key, aliases]) =>
      `IF(REGEXMATCH(UPPER(${expr}),${quote(aliases.map(regexEscape).join("|"))}),${quote(key)},${rest})`,
    `TRIM(UPPER(${expr}))`,
  );
}
const key = (expr: string) =>
  `IF(${expr}="",0,VALUE(RIGHT(${expr},2)&MID(${expr},4,2)&LEFT(${expr},2)))`;
/** Template is current-day only. A copied daily tab MUST receive its immutable day. */
export function activeAccountFormula(day: string | "template") {
  if (day !== "template" && !/^\d{2}\/\d{2}\/\d{2}$/.test(day))
    throw new Error("Invalid dropdown date");
  const date =
    day === "template"
      ? "MOD(YEAR(TODAY())+543,100)*10000+MONTH(TODAY())*100+DAY(TODAY())"
      : String(Number(dg(day).slice(4) + dg(day).slice(2, 4) + dg(day).slice(0, 2)));
  const r = (col: string) => `INDEX(reg,0,${col.charCodeAt(0) - 64})`;
  // JSON.stringify escapes slash/quote; exact quoted alias membership, never substring names.
  const jsonName = `CHAR(34)&SUBSTITUTE(SUBSTITUTE(n,CHAR(92),CHAR(92)&CHAR(92)),CHAR(34),CHAR(92)&CHAR(34))&CHAR(34)`;
  const identity = `((nums<>"")*(nums=IFERROR(REGEXEXTRACT(n,"[0-9]{6,20}$"),""))+EXACT(rnames,TRIM(n))+EXACT(restored,TRIM(n))+(IFERROR(FIND(${jsonName},aliases),0)>0))`;
  const active = `SUMPRODUCT((rnames<>"")*(rbanks=${bank("b")})*(starts<=daykey)*((ends=0)+(daykey<ends))*${identity})=0`;
  const filter = `FILTER(names,names<>"",MAP(names,banks,LAMBDA(n,b,IF(n="",FALSE,${active}))))`;
  return `=IFERROR(ARRAYFORMULA(LET(names,FILTER(U2:U534,U2:U534<>""),banks,FILTER(V2:V534,U2:U534<>""),reg,IFERROR(FILTER('บัญชีปิดใช้งาน'!A2:I1000,'บัญชีปิดใช้งาน'!A2:A1000<>""),{"","","","","","","","",""}),rnames,${r("A")},rbanks,${bank(r("B"))},nums,${r("C")},starts,${key(r("E"))},ends,${key(r("H"))},aliases,${r("G")},restored,${r("I")},daykey,${date},${filter})),"")`;
}
export const specialAccountFormula =
  '={"ฝากลอย";"ตัดเครดิต";IFERROR(FILTER(AK2:AK534,AK2:AK534<>""),"")}';
export function activeOptionRequests(sheetId: number, title: string) {
  if (title !== "ต้นฉบับ" && !isDailyTab(title)) throw new Error("Invalid dropdown tab");
  const day =
    title === "ต้นฉบับ"
      ? "template"
      : `${dg(title).slice(0, 2)}/${dg(title).slice(2, 4)}/${dg(title).slice(4)}`;
  const local = `'${title.replace(/'/g, "''")}'`;
  return [
    ...[
      [35, specialAccountFormula],
      [36, activeAccountFormula(day)],
    ].map(([col, formula]) => ({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 1,
          endRowIndex: 2,
          startColumnIndex: Number(col),
          endColumnIndex: Number(col) + 1,
        },
        cell: { userEnteredValue: { formulaValue: formula } },
        fields: "userEnteredValue",
      },
    })),
    ...[3, 7, 15].map((col) => ({
      setDataValidation: {
        range: {
          sheetId,
          startRowIndex: 1,
          endRowIndex: 534,
          startColumnIndex: col,
          endColumnIndex: col + 1,
        },
        rule: {
          strict: true,
          showCustomUi: true,
          condition: {
            type: "ONE_OF_RANGE",
            values: [
              {
                userEnteredValue: `=${local}!$${col === 15 ? "AJ" : "AK"}$2:$${col === 15 ? "AJ" : "AK"}$534`,
              },
            ],
          },
        },
      },
    })),
  ];
}
