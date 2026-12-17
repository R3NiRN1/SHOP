'use client';
import { useState } from 'react';
import type { GrowerLot } from '@prisma/client';

export default function LotForm({lot}:{lot?:GrowerLot}) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  return <form onSubmit={async event=>{
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    try {
      const result=await fetch('/api/grower/lots',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...fields,harvestYear:Number(fields.harvestYear),id:lot?.id,version:lot?.version})});
      if(!result.ok) throw new Error((await result.json()).error);
      window.location.reload();
    } catch(err) {setBusy(false);setError(err instanceof Error?err.message:'Could not save.');}
  }}>
    <label>Crop and lot reference<input name="label" required maxLength={120} defaultValue={lot?.label}/></label>
    <label>Harvest year<input name="harvestYear" type="number" min="1900" required defaultValue={lot?.harvestYear}/></label>
    <label>Production region<input name="region" required maxLength={120} defaultValue={lot?.region}/></label>
    <label>Pack size and unit<input name="pack" required maxLength={120} defaultValue={lot?.pack}/></label>
    <label>Notes and provenance<textarea name="notes" maxLength={3000} defaultValue={lot?.notes}/></label>
    <p role="alert">{error}</p><button disabled={busy}>Save lot</button>
  </form>;
}
