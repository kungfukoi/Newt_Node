import { selectStyleFinderPage } from "./stylefinder-catalog.js";

const prefix="stylefinder-";
const fail=(message,status=503)=>{throw Object.assign(new Error(message),{status});};
const browseCategories=(categories,looks)=>[...new Set([...categories,...looks.map(look=>look.category).filter(Boolean)])];
export function createStyleFinderAudition({readSharedCompact=async()=>null,readCreatedLooks=async()=>[],readSharedLooks=async()=>null}={}) {
  async function read(){
    const compact = await readSharedCompact();
    if (compact) return compact;
    fail("Set the Shared Looks Catalog folder in Settings → Library Sources.");
  }
  function style(value){
    const id=prefix+value.id;
    const {sourceProvider,sourceAttribution,sourceUrl,...look}=value;
    const source=sourceProvider==="Newt"
      ? {sourceProvider,sourceAttribution}
      : {sourceProvider:"Local catalog",sourceAttribution:"Local catalog"};
    return {...look,...source,id,catalogId:id,
      ...(value.similarStyles?{similarStyles:value.similarStyles.map(style)}:{})};
  }
  async function searchShared(query){
    const compact=await readSharedCompact();
    if(!compact)return null;
    const result=compact.search(query);
    return {...result,styles:result.styles.map(style)};
  }
  async function search(query={}){
    const [custom,catalog]=await Promise.allSettled([query.own?[]:readCreatedLooks(),read()]);
    const created=custom.status==="fulfilled"?custom.value:[];
    const page=selectStyleFinderPage(created,query);
    const warning=custom.status==="rejected"?[`User Looks unavailable: ${custom.reason.message}`]:[];
    let result;
    try{
      if(catalog.status==="rejected")throw catalog.reason;
      result=await catalog.value.search({...query,offset:Math.max(0,page.offset-page.total)});
      if(!result.ready)fail("The local catalog source folder is unavailable. Reconnect it and refresh.");
    }catch(error){
      if(!created.length){if(error.status)throw error;fail("The local catalog source folder is unavailable. Reconnect it and refresh.");}
      warning.push(`Looks Catalog unavailable: ${error.message}`);
      result={ready:true,populating:false,total:0,indexed:0,categories:[],styles:[]};
    }
    const categories=browseCategories(result.categories,created);
    const styles=[...page.styles,...result.styles.slice(0,page.limit-page.styles.length).map(style)];
    return {...result,offset:page.offset,limit:page.limit,total:result.total+page.total,indexed:result.indexed+page.indexed,
      categories,source:"stylefinder",sourceLabel:"Looks Catalog",styles,...(warning.length?{warning:warning.join(" ")}:{})};
  }
  async function searchSharedUserLooks(query={}){
    const [shared,catalog]=await Promise.allSettled([readSharedLooks(),read().then(value=>value.search({limit:1}))]);
    if(shared.status==="rejected")throw shared.reason;
    const {looks=[],looksDirectory=""}=shared.value||{};
    const categories=browseCategories(catalog.status==="fulfilled"?catalog.value.categories:[],looks);
    return {...selectStyleFinderPage(looks,query),ready:true,source:"shared-user-looks",categories,looksDirectory,
      warning:shared.value===null?"Set the Shared User Looks folder in Settings → Library Sources.":""};
  }
  async function detail(id){
    if(typeof id!=="string"||!id.startsWith(prefix)||!/^[a-z0-9-]{1,100}$/.test(id.slice(prefix.length)))fail("Choose a valid catalog look.",400);
    try{return {style:style((await (await read()).detail(id.slice(prefix.length))).style)};}
    catch(error){if(error.status)throw error;fail("This catalog look is unavailable in the local source folder.");}
  }
  async function asset(file,version){
    if(version===undefined)return (await read()).asset(file);
    const compact=await readSharedCompact();
    if(!compact)fail("The shared catalog image is unavailable. Refresh the catalog.",404);
    return compact.asset(file,version);
  }
  return {search,searchShared,searchSharedUserLooks,detail,asset};
}
export function registerStyleFinderAuditionRoutes(app,catalog){
  const error=(res,e)=>res.status(e.status||503).json({error:e.status?e.message:"This image is unavailable in the local catalog folder."});
  app.get("/api/style-library/stylefinder",async(req,res)=>{try{res.json(await catalog.search({...req.query,refresh:req.query.refresh==="1",own:req.query.own==="1"}));}catch(e){error(res,e);}});
  app.get("/api/style-library/shared-user-looks",async(req,res)=>{
    try{res.json(await catalog.searchSharedUserLooks(req.query));}
    catch(e){res.status(e.status||503).json({error:e.status?e.message:"Could not load User Looks. Check the Shared User Looks folder and refresh."});}
  });
  app.get("/api/style-library/stylefinder/:id",async(req,res)=>{try{res.json(await catalog.detail(req.params.id));}catch(e){error(res,e);}});
  app.get("/api/style-library/stylefinder-image",async(req,res)=>{
    try{
      const {filename,mimeType}=await catalog.asset(req.query.file,req.query.v);
      res.sendFile(filename,{headers:{"Content-Type":mimeType,"Cache-Control":"private, max-age=60","X-Content-Type-Options":"nosniff"}});
    }catch(e){
      if(e.code==="ENOENT")res.status(404).json({error:"This example has not downloaded yet."});
      else error(res,e);
    }
  });
}
