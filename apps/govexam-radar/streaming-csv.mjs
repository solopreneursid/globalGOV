// Bounded UTF-8 RFC 4180-style streaming CSV reader. No dependencies.
export async function* csvRows(chunks,{delimiter=",",maxBytes=200*1024*1024,maxField=1024*1024,maxColumns=256,maxRows=500000}={}){
 if(![",",";","\t"].includes(delimiter)||![maxBytes,maxField,maxColumns,maxRows].every(x=>Number.isSafeInteger(x)&&x>0))throw Error("csv_limits_invalid");
 const decoder=new TextDecoder("utf-8",{fatal:true});let field="",row=[],state="plain",bytes=0,rows=0,skipLf=false,started=false;
 const fieldEnd=()=>{if(row.length>=maxColumns)throw Error("csv_column_budget");row.push(field);field="";state="plain";};
 function rowEnd(){fieldEnd();const out=row;row=[];started=false;if(++rows>maxRows)throw Error("csv_row_budget");return out;}
 function append(ch){field+=ch;if(field.length>maxField)throw Error("csv_field_budget");}
 function* consume(s){for(const ch of s){
  if(skipLf){skipLf=false;if(ch==="\n")continue;}
  started=true;
  if(state==="quoted"){if(ch==='"')state="afterQuote";else append(ch);continue;}
  if(state==="afterQuote"){if(ch==='"'){append(ch);state="quoted";continue;}if(ch!==delimiter&&ch!=="\r"&&ch!=="\n")throw Error("csv_invalid_quote");}
  if(ch===delimiter){fieldEnd();continue;}
  if(ch==="\r"||ch==="\n"){skipLf=ch==="\r";yield rowEnd();continue;}
  if(ch==='"'){if(field.length||state!=="plain")throw Error("csv_invalid_quote");state="quoted";continue;}
  append(ch);
 }}
 for await(const chunk of chunks){if(!(chunk instanceof Uint8Array))throw Error("csv_chunk_invalid");bytes+=chunk.byteLength;if(bytes>maxBytes)throw Error("csv_byte_budget");yield* consume(decoder.decode(chunk,{stream:true}));}
 yield* consume(decoder.decode());if(state==="quoted")throw Error("csv_truncated_quote");if(started||row.length||field.length)yield rowEnd();
}
export async function scanCsv(chunks,{delimiter=",",...limits}={}){
 let header=null,count=0;for await(const row of csvRows(chunks,{delimiter,...limits})){
  if(!header){if(row.length<2||row.some(x=>!x.trim()||x.length>150)||new Set(row).size!==row.length)throw Error("csv_header_invalid");header=row;continue;}
  if(row.length!==header.length)throw Error("csv_row_width_mismatch");count++;
 }if(!header)throw Error("csv_empty");return {columns:header,rows:count};
}
