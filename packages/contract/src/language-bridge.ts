// Reports and switches the game's own language.
export const LANGUAGE_BRIDGE = `
  // Older kits list nothing; the games contract requires en and pl.
  function sendLanguages(){
    try{
      var kit=window.GameKit;
      if(!kit||typeof kit.t!=='function')return;
      post({type:'languages',languages:Array.isArray(kit.languages)?kit.languages.map(String):['en','pl'],
        current:String(kit.locale||document.documentElement.lang||''),live:typeof kit.setLocale==='function'});
    }catch(err){}
  }
  function setLanguage(language){
    try{
      var kit=window.GameKit;
      if(kit&&typeof kit.setLocale==='function')kit.setLocale(String(language));
    }catch(err){}
    sendLanguages();
  }
  // The kit rewrites <html lang> on every change, in-game ones too.
  function onLanguage(){sendLanguages();sendMeta();sendControls();}
  function watchLanguage(){
    sendLanguages();
    if('MutationObserver'in window){new MutationObserver(onLanguage).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});}
  }`;
