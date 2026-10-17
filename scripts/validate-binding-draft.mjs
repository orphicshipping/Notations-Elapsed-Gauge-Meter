// AGPL-3.0-only. Pure draft tooling, never native decoding or scientific evaluation.
import {createHash} from 'node:crypto';
import {types} from 'node:util';
import {parseDocument} from '../src/evidence.mjs';
const TOP=['schema','bindingId','revision','origin','provider','device','channel','fields','statusMap','sentinels','conversion','clock','evidenceRefs'];
const HASH=/^[a-f0-9]{64}$/, ID=/^[A-Za-z0-9._-]{1,128}$/;
// RFC6901 syntax only; a single pass avoids ambiguous nested-regex backtracking.
function isPointer(value){
  if(value==='')return true;
  if(value[0]!=='/')return false;
  for(let i=1;i<value.length;i++)if(value[i]==='~'){
    if(value[i+1]!=='0'&&value[i+1]!=='1')return false;
    i++;
  }
  return true;
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ptr=s=>String(s).replaceAll('~','~0').replaceAll('/','~1');
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const INVALID=new Set(['BINDING_DOCUMENT_INVALID','BINDING_VERSION_UNSUPPORTED','BINDING_MAPPING_CONFLICT','BINDING_EVIDENCE_HASH_MISMATCH']);
const ORDER={'':TOP,provider:['id','version','nativeSchemaId','nativeSchemaVersion'],device:['identityField','scope'],
  channel:['id','quantityKind','boundary','nativeUnit','canonicalUnit','unitBasis','signConvention'],
  fields:['value','status','sourceTime','acquisitionStart','acquisitionEnd','sequence'],statusMap:['native','normalized'],
  sentinels:['native','meaning','evidenceRef'],conversion:['operation','evidenceRefs'],
  clock:['sourceDomain','acquisitionDomain','epochEvidenceRef','updateMeaning','uncertaintyEvidenceRef'],evidenceInventory:['sha256','bytes','locators']};
function comparePaths(a,b,arraysA,arraysB){
  const aa=a.split('/').slice(1),bb=b.split('/').slice(1);let parent=[],schemaPath=[];
  for(let i=0;i<Math.min(aa.length,bb.length);i++){
    const x=aa[i],y=bb[i],path=parent.length?'/'+parent.join('/'):'',inArray=arraysA.has(path);
    // Descriptor unknown keys can share the inventory diagnostic namespace.
    // Keep object and array containers distinct even when their paths coincide.
    if(inArray!==arraysB.has(path))return inArray?1:-1;
    if(x!==y){
      if(inArray&&/^\d+$/.test(x)&&/^\d+$/.test(y))return Number(x)-Number(y);
      const name=schemaPath.join('/');
      const order=Object.hasOwn(ORDER,name)?ORDER[name]:/(?:evidenceRefs|EvidenceRef|evidenceRef)$/.test(name)?['sha256','locator']:[];
      const rank=k=>order.includes(k)?order.indexOf(k):order.length;
      return rank(x)-rank(y)||(x<y?-1:1);
    }
    if(!inArray)schemaPath.push(x);
    parent.push(x);
  }return aa.length-bb.length;
}
// Inspect caller inventory without invoking accessors, iteration hooks or proxy traps.
function dataValues(v,array=false){
  if(!v||typeof v!=='object'||types.isProxy(v))throw Error('Expected plain caller data.');
  const proto=Object.getPrototypeOf(v);
  if(array?(!Array.isArray(v)||proto!==Array.prototype):proto!==Object.prototype&&proto!==null)throw Error('Custom prototype.');
  const ds=Object.getOwnPropertyDescriptors(v),keys=Reflect.ownKeys(ds);
  if(keys.some(k=>typeof k!=='string'))throw Error('Symbol key.');
  if(array){
    const n=ds.length?.value;if(!Number.isSafeInteger(n)||n>64||keys.length!==n+1)throw Error('Array bound/shape.');
    return Array.from({length:n},(_,i)=>{const d=ds[i];if(!d?.enumerable||!Object.hasOwn(d,'value'))throw Error('Array accessor/hole.');return d.value;});
  }
  const result=Object.create(null);
  for(const k of keys){const d=ds[k];if(!d.enumerable||!Object.hasOwn(d,'value'))throw Error('Accessor/hidden key.');result[k]=d.value;}
  return result;
}

/** Only in-memory declared data and caller-supplied bytes; no I/O or conversions. */
export function validateBindingDraft(rawDescriptorText,evidenceInventory) {
  const diagnostics=[],containers=new WeakMap();let arrayPaths=new Set(),descriptorSha256=null,doc=null,decoded=false,structureValid=true;
  const add=(code,path,detail)=>{const d={code,path,detail};diagnostics.push(d);containers.set(d,arrayPaths);if(code==='BINDING_DOCUMENT_INVALID')structureValid=false;};
  const bad=(path,detail)=>add('BINDING_DOCUMENT_INVALID',path,detail);
  const object=(v,keys,p)=>{
    if(!plain(v)){bad(p,'Expected an exact-key object.');return false;}
    for(const k of keys)if(!Object.hasOwn(v,k))bad(p+'/'+ptr(k),'Required key is absent.');
    for(const k of Object.keys(v).sort())if(!keys.includes(k))bad(p+'/'+ptr(k),'Unknown key.');
    return true;
  };
  const text=(v,p,nullable=false,kind='text')=>{
    if(nullable&&v===null)return true;
    if(typeof v!=='string'||v.length>1024||!v.isWellFormed()||(kind!=='pointer'&&!v.trim())||
      (kind==='id'&&(!ID.test(v)||v==='.'||v==='..'))||(kind==='pointer'&&!isPointer(v))){bad(p,'Invalid bounded string or selector.');return false;}
    return true;
  };
  const choice=(v,values,p,nullable=false)=>{if(!(nullable&&v===null)&&!values.includes(v))bad(p,'Unknown enum or wrong type.');};
  const list=(v,p)=>{if(!Array.isArray(v)||v.length>64){bad(p,'Expected an array of at most 64 entries.');return false;}return true;};
  const sources=new Map(),ambiguous=new Set(),references=[];let byteCount=0;
  try{
    const items=dataValues(evidenceInventory,true);arrayPaths.add('/evidenceInventory');
    items.forEach((item,i)=>{
      const p='/evidenceInventory/'+i;
      try{
        const r=dataValues(item);
        if(!object(r,['sha256','bytes','locators'],p))return;
        const h=typeof r.sha256==='string'&&HASH.test(r.sha256);
        if(!h)bad(p+'/sha256','Expected lowercase SHA-256.');
        if(!types.isUint8Array(r.bytes)||![Uint8Array.prototype,Buffer.prototype].includes(Object.getPrototypeOf(r.bytes)))throw Error('Expected Uint8Array bytes.');
        const length=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get.call(r.bytes);
        byteCount+=length;if(byteCount>1048576)throw Error('Inventory exceeds 1 MiB.');
        const locators=dataValues(r.locators,true),seen=new Set();arrayPaths.add(p+'/locators');
        for(let j=0;j<locators.length;j++){
          if(!text(locators[j],p+'/locators/'+j))continue;
          if(seen.has(locators[j]))bad(p+'/locators/'+j,'Duplicate locator.');seen.add(locators[j]);
        }
        if(h){
          if(sources.has(r.sha256)||ambiguous.has(r.sha256)){bad(p+'/sha256','Ambiguous duplicate inventory hash.');ambiguous.add(r.sha256);sources.delete(r.sha256);}
          else sources.set(r.sha256,seen);
          if(sha(r.bytes)!==r.sha256)add('BINDING_EVIDENCE_HASH_MISMATCH',p+'/bytes','Inventory bytes do not match declared hash.');
        }
      }catch{bad(p,'Invalid inventory entry, byte bound or plain-data shape.');}
    });
  }catch{bad('/evidenceInventory','Expected at most 64 unambiguous plain inventory records.');}
  // Separate parsed descriptor containers from inspected caller inventory.
  arrayPaths=new Set();
  const ref=(v,p)=>{if(object(v,['sha256','locator'],p)){
    const h=typeof v.sha256==='string'&&HASH.test(v.sha256);if(!h)bad(p+'/sha256','Expected lowercase SHA-256.');
    const l=text(v.locator,p+'/locator');if(h&&l)references.push({value:v,path:p});
  }};
  const refs=(v,p)=>{if(list(v,p))v.forEach((r,i)=>ref(r,p+'/'+i));};
  function bounded(v,p=''){
    // Record actual parsed array containers; digit-only object keys stay lexical.
    if(Array.isArray(v))arrayPaths.add(p);
    if(typeof v==='string'&&(v.length>1024||!v.isWellFormed()))bad(p,'Decoded string exceeds limit or has an unpaired surrogate.');
    if(typeof v==='number'&&!Number.isFinite(v))bad(p,'Numbers must be finite.');
    if(v&&typeof v==='object')for(const k of Object.keys(v)){
      if(k.length>1024||!k.isWellFormed())bad(p+'/'+ptr(k),'Invalid decoded key.');bounded(v[k],p+'/'+ptr(k));
    }
  }
  if(typeof rawDescriptorText!=='string'||!rawDescriptorText.isWellFormed())bad('','Descriptor must be well-formed Unicode text.');
  else {
    descriptorSha256=sha(rawDescriptorText);
    if(Buffer.byteLength(rawDescriptorText,'utf8')>65536)bad('','Descriptor exceeds 64 KiB UTF-8.');
    else try{doc=parseDocument(rawDescriptorText);decoded=true;bounded(doc);}catch{bad('','Malformed, duplicate-key or over-depth JSON.');}
  }
  if(decoded&&object(doc,TOP,'')){
    if(typeof doc.schema!=='string')bad('/schema','Schema must be a string.');
    else if(doc.schema!=='microgauge-binding-draft/1')add('BINDING_VERSION_UNSUPPORTED','/schema','Descriptor schema is unsupported.');
    text(doc.bindingId,'/bindingId',false,'id');
    if(!Number.isSafeInteger(doc.revision)||doc.revision<1)bad('/revision','Revision must be a positive safe integer.');
    choice(doc.origin,['synthetic','documented-native'],'/origin');
    if(object(doc.provider,['id','version','nativeSchemaId','nativeSchemaVersion'],'/provider'))
      for(const k of ['id','version','nativeSchemaId','nativeSchemaVersion'])text(doc.provider[k],'/provider/'+k,true);
    if(object(doc.device,['identityField','scope'],'/device')){
      text(doc.device.identityField,'/device/identityField',true,'pointer');text(doc.device.scope,'/device/scope',true);
    }
    if(object(doc.channel,['id','quantityKind','boundary','nativeUnit','canonicalUnit','unitBasis','signConvention'],'/channel')){
      text(doc.channel.id,'/channel/id',false,'id');
      choice(doc.channel.quantityKind,['temperature','power','energy','voltage','current','utilization','frequency','categorical','count'],'/channel/quantityKind');
      for(const k of ['boundary','nativeUnit','canonicalUnit'])text(doc.channel[k],'/channel/'+k,true);
      choice(doc.channel.unitBasis,['absolute','relative','categorical'],'/channel/unitBasis',true);
      choice(doc.channel.signConvention,['positive-charge','positive-discharge','not-applicable'],'/channel/signConvention',true);
    }
    if(object(doc.fields,['value','status','sourceTime','acquisitionStart','acquisitionEnd','sequence'],'/fields'))
      for(const k of ['value','status','sourceTime','acquisitionStart','acquisitionEnd','sequence'])text(doc.fields[k],'/fields/'+k,true,'pointer');
    if(list(doc.statusMap,'/statusMap'))doc.statusMap.forEach((s,i)=>{
      const p='/statusMap/'+i;if(!object(s,['native','normalized'],p))return;
      if(!['string','boolean','number'].includes(typeof s.native)||typeof s.native==='number'&&!Number.isFinite(s.native))bad(p+'/native','Invalid native status token.');
      choice(s.normalized,['valid','unavailable','stale','invalid','out-of-range-for-provider','collection-error'],p+'/normalized');
    });
    if(list(doc.sentinels,'/sentinels'))doc.sentinels.forEach((s,i)=>{
      const p='/sentinels/'+i;if(!object(s,['native','meaning','evidenceRef'],p))return;
      if(!['string','number'].includes(typeof s.native)||typeof s.native==='number'&&!Number.isFinite(s.native))bad(p+'/native','Invalid sentinel token.');
      text(s.meaning,p+'/meaning');ref(s.evidenceRef,p+'/evidenceRef');
    });
    if(object(doc.conversion,['operation','evidenceRefs'],'/conversion')){
      choice(doc.conversion.operation,['identity','absolute-mW-to-W','absolute-mJ-to-J','positive-discharge-to-positive-charge'],'/conversion/operation',true);
      refs(doc.conversion.evidenceRefs,'/conversion/evidenceRefs');
    }
    if(object(doc.clock,['sourceDomain','acquisitionDomain','epochEvidenceRef','updateMeaning','uncertaintyEvidenceRef'],'/clock')){
      for(const k of ['sourceDomain','acquisitionDomain'])text(doc.clock[k],'/clock/'+k,true);
      for(const k of ['epochEvidenceRef','uncertaintyEvidenceRef'])if(doc.clock[k]!==null)ref(doc.clock[k],'/clock/'+k);
      choice(doc.clock.updateMeaning,['sensor-update','collection-time','not-exposed','unknown'],'/clock/updateMeaning');
    }
    refs(doc.evidenceRefs,'/evidenceRefs');
    const unresolved=(p)=>add('BINDING_FIELD_UNRESOLVED',p,'Required semantic declaration is unresolved.');
    for(const [name,keys] of [['provider',['id','version','nativeSchemaId','nativeSchemaVersion']],['device',['identityField','scope']],
      ['channel',['boundary','nativeUnit','canonicalUnit','unitBasis','signConvention']],['fields',['value','status']],['conversion',['operation']]])
      if(plain(doc[name]))for(const k of keys)if(doc[name][k]===null)unresolved('/'+name+'/'+k);
    for(const key of ['statusMap','evidenceRefs'])if(Array.isArray(doc[key])&&!doc[key].length)unresolved('/'+key);
    const conflict=(p)=>add('BINDING_MAPPING_CONFLICT',p,'Incompatible declared mapping.');
    if(plain(doc.channel)){
      const c=doc.channel,op=doc.conversion?.operation;
      const unitTable={temperature:['°C'],power:['W'],energy:['J','Wh'],voltage:['V','µV'],current:['A'],utilization:['%'],frequency:['MHz'],categorical:['state'],count:['count']};
      const units=typeof c.quantityKind==='string'&&Object.hasOwn(unitTable,c.quantityKind)?unitTable[c.quantityKind]:null;
      if(units&&typeof c.canonicalUnit==='string'&&!units.includes(c.canonicalUnit))conflict('/channel/canonicalUnit');
      const native=units?[...units,...(c.quantityKind==='power'?['mW']:c.quantityKind==='energy'?['mJ']:[])]:[];
      if(units&&typeof c.nativeUnit==='string'&&!native.includes(c.nativeUnit))conflict('/channel/nativeUnit');
      if(typeof doc.device?.scope==='string'&&typeof c.boundary==='string'&&doc.device.scope!==c.boundary)conflict('/channel/boundary');
      if(['power','energy'].includes(c.quantityKind)&&c.unitBasis!==null&&c.unitBasis!=='absolute')conflict('/channel/unitBasis');
      if(c.quantityKind==='categorical'&&c.unitBasis!==null&&c.unitBasis!=='categorical')conflict('/channel/unitBasis');
      if(c.quantityKind!=='categorical'&&c.unitBasis==='categorical')conflict('/channel/unitBasis');
      const battery=c.quantityKind==='power'&&c.boundary==='battery-terminal';
      if(battery&&c.signConvention==='not-applicable')conflict('/channel/signConvention');
      if(op==='identity'&&c.nativeUnit!==null&&c.canonicalUnit!==null&&c.nativeUnit!==c.canonicalUnit)conflict('/conversion/operation');
      if(['identity','absolute-mW-to-W'].includes(op)&&battery&&c.signConvention==='positive-discharge')conflict('/conversion/operation');
      if(op==='absolute-mW-to-W'&&c.nativeUnit!==null&&c.canonicalUnit!==null&&
        !(c.quantityKind==='power'&&c.nativeUnit==='mW'&&c.canonicalUnit==='W'))conflict('/conversion/operation');
      if(op==='absolute-mJ-to-J'&&c.nativeUnit!==null&&c.canonicalUnit!==null&&
        !(c.quantityKind==='energy'&&c.nativeUnit==='mJ'&&c.canonicalUnit==='J'))conflict('/conversion/operation');
      if(op==='positive-discharge-to-positive-charge'&&
        (c.quantityKind!=='power'||c.boundary!==null&&c.boundary!=='battery-terminal'||
         c.nativeUnit!==null&&c.nativeUnit!=='W'||c.canonicalUnit!==null&&c.canonicalUnit!=='W'||
         c.unitBasis!==null&&c.unitBasis!=='absolute'||c.signConvention!==null&&c.signConvention!=='positive-discharge'))conflict('/conversion/operation');
      if((battery||op&&op!=='identity')&&Array.isArray(doc.conversion?.evidenceRefs)&&!doc.conversion.evidenceRefs.length)unresolved('/conversion/evidenceRefs');
    }
    if(Array.isArray(doc.statusMap)){
      const seen=new Set();doc.statusMap.forEach((s,i)=>{if(!plain(s)||!['string','boolean','number'].includes(typeof s.native))return;
        const key=typeof s.native+':'+String(s.native);
        if(seen.has(key))add('BINDING_MAPPING_CONFLICT','/statusMap/'+i+'/native','Duplicate typed native status token.');seen.add(key);
      });
    }
    if(plain(doc.clock)&&plain(doc.fields)){
      const c=doc.clock;
      if(c.updateMeaning==='unknown')unresolved('/clock/updateMeaning');
      if(['sensor-update','collection-time'].includes(c.updateMeaning)){
        if(c.sourceDomain===null)unresolved('/clock/sourceDomain');
        if(doc.fields.sourceTime===null)unresolved('/fields/sourceTime');
      }
      if(c.updateMeaning==='not-exposed'&&typeof doc.fields.sourceTime==='string')conflict('/fields/sourceTime');
      if(c.acquisitionDomain===null&&(typeof doc.fields.acquisitionStart==='string'||typeof doc.fields.acquisitionEnd==='string'))unresolved('/clock/acquisitionDomain');
    }
  }
  for(const {value:r,path:p} of references){
    if(!sources.has(r.sha256))add('BINDING_EVIDENCE_MISSING',p,'Referenced inventory bytes are absent or ambiguous.');
    else if(!sources.get(r.sha256).has(r.locator))add('BINDING_EVIDENCE_MISSING',p+'/locator','Referenced locator is absent from inventory.');
  }
  diagnostics.sort((a,b)=>comparePaths(a.path,b.path,containers.get(a),containers.get(b)));
  const status=diagnostics.some(d=>INVALID.has(d.code))?'INVALID':diagnostics.length?'INCOMPLETE':'WELL_FORMED';
  return {schema:'microgauge-binding-validation/1',descriptorSha256,structureValid,
    bindingCompleteness:status==='WELL_FORMED'?'declared-complete':'incomplete',status,diagnostics,
    declaredOrigin:status!=='INVALID'&&doc?doc.origin:null,
    actualArchiveImported:false,semanticEvidenceVerified:false,providerQualified:false,actionable:false,executable:false};
}
