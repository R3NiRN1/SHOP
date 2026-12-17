import {mount} from './store.mjs';
if(/^#[a-f0-9]{64}$/.test(location.hash)){sessionStorage.setItem('operator',location.hash.slice(1));history.replaceState(null,'','/');}
const request=(path,opts={})=>fetch(path,{...opts,headers:{...opts.headers,Authorization:'Bearer '+sessionStorage.getItem('operator')}});
const data=await (await request('/data')).json();
function settings(el,esc,fail){
  const fields=(v,list)=>list.map(k=>`<label>${k}<input name="${k}" value="${esc(v[k])}"></label>`).join('');
  el.innerHTML=`<h2>Store settings</h2><form id="profile">${fields(data.profile,['name','label','title','intro','policy'])}<label>Colour<select name="theme">${['forest','plum','ocean'].map(t=>'<option '+(t===data.profile.theme?'selected':'')+'>'+t+'</option>').join('')}</select></label><button>Save settings</button></form>
    <h2>Catalogue</h2><label>Edit product<select id="pick"><option value="">New product</option>${data.items.map((v,i)=>`<option value="${i}">${esc(v.name)} ${v.published?'':'(draft)'}</option>`).join('')}</select></label><form id="item"></form>`;
  const item=el.querySelector('#item'),pick=el.querySelector('#pick');
  pick.onchange=()=>{
    const v=data.items[pick.value]||{};
    item.innerHTML=`<input type="hidden" name="id" value="${esc(v.id)}"><input type="hidden" name="version" value="${esc(v.version)}">${fields(v,['name','species','price','stock'])}<label>Description<textarea name="description">${esc(v.description)}</textarea></label><label><input type="checkbox" name="published" ${v.published?'checked':''}> Published</label><button>Save product</button>`;
  };
  pick.onchange();
  el.onsubmit=async e=>{
    e.preventDefault();
    const body=Object.fromEntries(new FormData(e.target));
    body.action=e.target.id;body.published=body.published==='on';
    try{
      const res=await request('/edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if(!res.ok)throw new Error((await res.json()).error);
      location.reload();
    }catch(err){fail(err);}
  };
}
mount(document.querySelector('main'),{...data,pilot:true,settings,request});
