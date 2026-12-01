// Evidence-only extraction. Never infer calendar or working-day deadlines.
const months={enero:1,febrero:2,marzo:3,abril:4,mayo:5,junio:6,julio:7,agosto:8,septiembre:9,setiembre:9,octubre:10,noviembre:11,diciembre:12,january:1,february:2,march:3,april:4,may:5,june:6,july:7,august:8,september:9,october:10,november:11,december:12};
function iso(y,m,d){const s=String(y)+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0");const t=Date.parse(s+"T00:00:00Z");return /^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?s:null;}
export function extractDeadlineEvidence(text,{language="en"}={}){
 if(typeof text!=="string"||text.length>2*1024*1024||!["en","es"].includes(language))throw Error("deadline_inputs");
 const labels=language==="es"?/(?:plazo de presentaci[oó]n de solicitudes|fecha l[ií]mite de presentaci[oó]n|presentaci[oó]n de solicitudes)/iu:/(?:closing date|last date (?:for|of) (?:submission|receipt)|deadline for (?:submission|applications))/iu;
 const found=new Set();let relative=false,matched=0;
 for(const raw of text.split(/[\n\f]+/)){
  if(!labels.test(raw))continue;matched++;
  if(matched>2000)throw Error("deadline_line_budget");
  const s=raw.slice(0,1500).toLowerCase().replace(/\s+/g," ");
  const at=s.search(labels);const line=s.slice(at);
  if(/\b(?:d[ií]as? h[aá]biles|d[ií]as? naturales|working days?|calendar days?|within \d+ days?|from the date)\b/iu.test(line)){relative=true;continue;}
  for(const m of line.matchAll(/\b(\d{1,2})(?:\s+de)?\s+([a-z]+)(?:\s+de)?\s+(20\d{2})\b/g)){const day=iso(m[3],months[m[2]],m[1]);if(day)found.add(day);}
  if(language==="en")for(const m of line.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/g)){const day=iso(m[3],m[2],m[1]);if(day)found.add(day);}
 }
 const dates=[...found].sort();return {state:relative?"relative_or_ambiguous":dates.length===1?"explicit_date_candidate":dates.length>1?"conflicting_dates":"not_found",date:!relative&&dates.length===1?dates[0]:null,dates,matchedLines:matched,publicationAuthorized:false};
}
