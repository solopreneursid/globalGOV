const MAX_BYTES=512*1024,MAX_LINKS=40;
const recruitment=/(?:recruit|career|vacanc|employment|job(?:s|posting)?|advertisement|opportunit|hiring)/i;
export function governmentHost(host){
 return /(?:^|\.)(?:gov|gov\.uk|gov\.in|gov\.au|govt\.nz|gc\.ca|gov\.sg|gov\.mb\.ca|europa\.eu)$/.test(host);
}
function candidate(raw,base,label){
 try{
  const u=new URL(raw.replace(/&amp;/gi,"&"),base);
  if(u.protocol!=="https:"||u.port||u.username||u.password||!governmentHost(u.hostname)||u.href.length>1000)return null;
  u.hash="";
  if(u.search||/\b(?:login|sign[-_]?in|logout|register|account|captcha)\b/i.test(u.pathname))return null;
  const text=label.replace(/<[^>]*>/g," ").replace(/\s+/g," ").slice(0,160).trim();
  if(!recruitment.test(u.pathname+" "+text)&&!(/\.pdf$/i.test(u.pathname)&&/recruit|vacanc|advert/i.test(base.pathname)))return null;
  if(u.href===base.href)return null;
  return {url:u.href,kind:/\.pdf$/i.test(u.pathname)?"pdf":/\.(?:xml|rss|atom)$/i.test(u.pathname)?"feed":"page",state:"candidate_only"};
 }catch{return null;}
}
export function discoverRecruitmentLinks(body,baseUrl,contentType){
 if(typeof body!=="string"||new TextEncoder().encode(body).byteLength>MAX_BYTES)throw Error("discovery_body_limit");
 const base=new URL(baseUrl);
 if(base.protocol!=="https:"||!governmentHost(base.hostname)||base.username||base.password||base.port)throw Error("discovery_seed_invalid");
 const results=new Map();
 const add=(url,label)=>{const item=candidate(url,base,label);if(item&&results.size<MAX_LINKS)results.set(item.url,item);};
 if(contentType==="text/html"){
  // Only conventional quoted href attributes; never execute scripts or interpret forms.
  const clean=body.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,"");
  for(const m of clean.matchAll(/<a\b[^>]*?\s+href\s*=\s*(?:"([^"]{1,1000})"|'([^']{1,1000})')[^>]*>([\s\S]{0,2000}?)<\/a\s*>/gi)){
   add(m[1]||m[2],m[3]);if(results.size>=MAX_LINKS)break;
  }
 }else if(["application/xml","text/xml","application/rss+xml"].includes(contentType)){
  // No XML entity expansion or external entity resolution.
  if(/<!DOCTYPE|<!ENTITY/i.test(body))throw Error("discovery_xml_unsafe");
  for(const m of body.matchAll(/<(?:loc|link)>\s*([^<]{1,1000})\s*<\/(?:loc|link)>/gi)){
   add(m[1].trim(),"");if(results.size>=MAX_LINKS)break;
  }
 }else throw Error("discovery_content_type_unsupported");
 return [...results.values()].sort((a,b)=>a.url.localeCompare(b.url));
}
