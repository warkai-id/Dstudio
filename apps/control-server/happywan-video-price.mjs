// HappyWan-720p charges output plus video references; image/audio add no charge.
export function happyWanVideoQuote(outputSeconds,referenceSeconds,unitPrice){
 if(!Number.isInteger(outputSeconds)||outputSeconds<2||outputSeconds>45||
    !Number.isFinite(referenceSeconds)||referenceSeconds<=0||referenceSeconds>45||
    !Number.isFinite(Number(unitPrice))||Number(unitPrice)<=0)return null;
 const rateMicros=Math.round(Number(unitPrice)*1e6);
 const costMicros=Math.round((outputSeconds+referenceSeconds)*rateMicros);
 return {referenceSeconds,costMicros,settlementCents:Math.ceil(costMicros/10000),
  reserveCents:Math.ceil((outputSeconds+45)*rateMicros/10000)};
}
