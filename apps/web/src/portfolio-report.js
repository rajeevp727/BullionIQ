// Local-only statement. Keep free-text notes and seller identities out of exports.
const headers=['Date','Metal','Purity','Grams','Rate INR/g','Making INR','GST INR','Paid INR'];
const fields=['date','metal','purity','weightGrams','ratePerGram','makingCharges','gstAmount','totalPaid'];
const enc=new TextEncoder();
const table=items=>[headers,...items.map(item=>fields.map(k=>item[k]??''))];
const encode=s=>enc.encode(s);
const join=parts=>{
  const bytes=new Uint8Array(parts.reduce((sum,b)=>sum+b.length,0));
  let i=0;
  for(const b of parts){bytes.set(b,i);i+=b.length;}
  return bytes;
};

// Small, uncompressed ZIP container for the fixed Office Open XML parts.
const u16=n=>[n&255,n>>>8&255];
const u32=n=>[...u16(n),...u16(n>>>16)];
function zip(files) {
  const chunks=[],directory=[];
  let offset=0;
  for(const [name,data] of Object.entries(files)){
    const path=encode(name),raw=encode(data);
    let crc=-1;
    for(const byte of raw){
      crc^=byte;
      for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const meta=[20,0,0,0,0,0,0,0,33,0,...u32(~crc),...u32(raw.length),...u32(raw.length),...u16(path.length),0,0];
    const local=Uint8Array.from([80,75,3,4,...meta]);
    chunks.push(local,path,raw);
    directory.push(Uint8Array.from([80,75,1,2,20,0,...meta,...Array(10).fill(0),...u32(offset)]),path);
    offset+=local.length+path.length+raw.length;
  }
  const central=join(directory),count=Object.keys(files).length;
  return join([...chunks,central,Uint8Array.from([80,75,5,6,0,0,0,0,...u16(count),...u16(count),...u32(central.length),...u32(offset),0,0])]);
}

function xml(value) {
  return String(value).replace(/[\u0000-\u001f\ufffe\uffff]/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
export function workbook(items) {
  const base='http://schemas.openxmlformats.org/',sheet=base+'spreadsheetml/2006/main';
  const rel=base+'officeDocument/2006/relationships';
  const link=(kind,target)=>`<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${target}"/></Relationships>`;
  const rows=table(items).map(row=>'<row>'+row.map(value=>Number.isFinite(value)?
    '<c><v>'+value+'</v></c>':'<c t="inlineStr"><is><t>'+xml(value)+'</t></is></c>').join('')+'</row>').join('');
  return zip({
    '[Content_Types].xml':`<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels':link('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':`<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="Purchases" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':link('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml':`<worksheet xmlns="${sheet}"><cols><col min="1" max="8" width="18" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`
  });
}

export function statement(items) {
  const rows=table(items).slice(1);
  const pages=Math.max(1,Math.ceil(rows.length/27)),objects=['','<< /Type /Catalog /Pages 2 0 R >>','',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const line=(x,y,n,value)=>'BT /F '+n+' Tf '+x+' '+y+' Td ('+
    String(value).replace(/[^ -~]/g,'?').replace(/[()\\]/g,'\\$&')+') Tj ET\n';
  const total=items.reduce((n,p)=>n+Math.round(p.totalPaid*100),0)/100;
  for(let i=0;i<pages;i++){
    let content='0.04 0.22 0.15 rg 0 524 842 71 re f 1 1 1 rg\n'+
      line(32,554,21,'BullionIQ   /   Purchase statement')+line(629,555,12,'Total paid INR '+total.toFixed(2))+
      '0.08 0.15 0.12 rg\n'+line(32,24,9,'Private   /   '+items.length+' invoices   /   Page '+(i+1)+' of '+pages);
    [headers,...rows.slice(i*27,i*27+27)].forEach((row,r)=>{
      const y=497-r*16;
      if(r%2===0)content+='0.93 0.96 0.92 rg 27 '+(y-4)+' 790 16 re f 0.08 0.15 0.12 rg\n';
      row.forEach((v,c)=>{content+=line(33+c*98,y,9,String(v).slice(0,16));});
    });
    const page=4+i*2;
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F 3 0 R >> >> /Contents '+(page+1)+' 0 R >>',
      '<< /Length '+content.length+' >>\nstream\n'+content+'endstream');
  }
  objects[2]='<< /Type /Pages /Count '+pages+' /Kids ['+Array.from({length:pages},(_,i)=>(4+i*2)+' 0 R').join(' ')+'] >>';
  let pdf='%PDF-1.4\n',xref='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
  for(let i=1;i<objects.length;i++){
    xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n';
    pdf+=i+' 0 obj\n'+objects[i]+'\nendobj\n';
  }
  return encode(pdf+xref+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n');
}
