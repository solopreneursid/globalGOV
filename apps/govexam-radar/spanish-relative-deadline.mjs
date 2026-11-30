// Spanish administrative deadlines: national lower bound vs jurisdiction-specific
// exact candidate. Article 30.6 may require both issuing and applicant calendars.
// Never claim an exact deadline from an incomplete holiday calendar.
const DAY=86400000,LAW="https://www.boe.es/buscar/act.php?id=BOE-A-2015-10565";
const NATIONAL=Object.freeze({
 2026:Object.freeze({source:"https://www.boe.es/buscar/doc.php?id=BOE-A-2025-23702",days:Object.freeze(["01-01","01-06","04-03","05-01","10-12","12-08","12-25"])}),
 2027:Object.freeze({source:"https://www.boe.es/buscar/doc.php?id=BOE-A-2026-23826",days:Object.freeze(["01-01","01-06","03-26","10-12","11-01","12-06","12-08"])})
});
const words={uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12,trece:13,catorce:14,quince:15,dieciséis:16,diecisiete:17,dieciocho:18,diecinueve:19,veinte:20,treinta:30,sesenta:60};
function stamp(x){if(typeof x!=="string"||!/^20\d{2}-\d{2}-\d{2}$/.test(x))throw Error("relative_date_invalid");const t=Date.parse(x+"T00:00:00Z");if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==x)throw Error("relative_date_invalid");return t;}
const iso=t=>new Date(t).toISOString().slice(0,10);
export function extractBoeRelativeRule(text){
 if(typeof text!=="string"||text.length>2*1024*1024)throw Error("relative_text_invalid");
 const normalized=text.normalize("NFC").replace(/\s+/g," ");
 const pattern=/plazo de presentaci[oó]n de solicitudes ser[aá] de (\d{1,2}|[a-záéíóú]+) d[ií]as (h[aá]biles|naturales) a contar desde el siguiente al de la publicaci[oó]n de esta resoluci[oó]n en el [«"“]?Bolet[ií]n Oficial del Estado[»"”]?/giu;
 const matches=[...normalized.matchAll(pattern)];
 if(matches.length!==1)return null;const m=matches[0],n=/^\d+$/.test(m[1])?Number(m[1]):words[m[1].toLowerCase()];
 if(!Number.isSafeInteger(n)||n<1||n>60)return null;
 return {days:n,unit:/naturales/i.test(m[2])?"calendar":"business",anchor:"boe_publication_next_day"};
}
export function computeSpanishRelative({publicationDate,rule,issuerCalendar=null,applicantCalendar=null}={}){
 const start=stamp(publicationDate);
 if(!rule||!Number.isSafeInteger(rule.days)||rule.days<1||rule.days>60||!["calendar","business"].includes(rule.unit)||rule.anchor!=="boe_publication_next_day")throw Error("relative_rule_invalid");
 const calendars=[issuerCalendar,applicantCalendar],complete=calendars.every(c=>c?.verified===true&&typeof c.jurisdiction==="string"&&/^https:\/\//.test(c.evidenceUrl||"")&&Array.isArray(c.holidays)&&c.holidays.length<=500&&stamp(c.from)<=start&&stamp(c.through)>=start+120*DAY);
 const extra=new Set();if(complete)for(const c of calendars)for(const d of c.holidays){stamp(d);extra.add(d);}
 const sources=new Set([LAW]);if(complete)for(const c of calendars)sources.add(c.evidenceUrl);
 function closed(t){const d=iso(t),y=d.slice(0,4),cal=NATIONAL[y];if(!cal)throw Error("relative_calendar_year_unavailable");sources.add(cal.source);return [0,6].includes(new Date(t).getUTCDay())||cal.days.includes(d.slice(5))||extra.has(d);}
 let t=start,left=rule.days;
 for(let i=0;left>0&&i<120;i++){t+=DAY;if(rule.unit==="calendar"||!closed(t))left--;}
 if(left)throw Error("relative_calendar_budget");while(closed(t)){t+=DAY;if(t-start>120*DAY)throw Error("relative_calendar_budget");}
 return {state:complete?"jurisdiction_date_candidate":"national_lower_bound",date:complete?iso(t):null,earliestDate:iso(t),calendarComplete:complete,sourceUrls:[...sources],publicationAuthorized:false};
}
