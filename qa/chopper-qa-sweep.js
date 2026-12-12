/* ============================================================
   Chopper QA sweep — تشغيل يدوي من كونسول المتصفح
   1) افتح https://onepiece-store-eg.vercel.app/ واستنى تحميل الصفحة.
   2) افتح Console والصق محتوى الملف ده ثم Enter.
   3) السكربت بيفتح شات تشوبر ويسأل كل الأسئلة ويرجّع JSON بالأسئلة والردود.
   4) عدّل قايمة QS في آخر الملف لو عايز أسئلة تانية.
   بين كل سؤال 6.5 ثانية عشان موديل الذكاء الاصطناعي ما يرجّعش 502 من السرعة.
   ============================================================ */
(async function(){
  function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
  var QS=[
    'مين مؤسس ستور وان بيس؟',
    'مين مؤلف ون بيس؟',
    'مين مؤلف ستور وان بيس؟',
    'مين تشوبر؟',
    'مين صاحب المتجر؟',
    'مين أشهر أبطال موبايل ليجندز',
    'أشهر معدات',
    'معدات الهجوم',
    'أشهر أبطال كلاش أوف كلانز',
    'أشهر معدات',
    'سعر ١٠٠ جوهرة موبايل ليجندز',
    'إزاي أشحن بفودافون كاش',
    'إيه أرخص طريقة أشحن بيها؟',
    'مين مؤسسك؟',
    'مين صنعك؟',
    'مين عملك؟',
    'مين مطورك؟',
    'أنا اشتريت من هنا قبل كده إيه؟'
  ];
  var btn=document.getElementById('chopChar'); if(btn){btn.click(); await sleep(1500);}
  var inp=document.getElementById('chopInput'); if(!inp) return 'no input';
  var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
  var out=[];
  for (var i=0;i<QS.length;i++){
    var before=document.querySelectorAll('.chop-msg').length;
    setter.call(inp, QS[i]); inp.dispatchEvent(new Event('input',{bubbles:true}));
    await sleep(200);
    document.getElementById('chopForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    var last='', stable=0, t0=Date.now();
    while(Date.now()-t0 < 26000){
      await sleep(700);
      var ms=[...document.querySelectorAll('.chop-msg')];
      var bots=ms.filter(m=>m.className.indexOf('bot')>=0);
      var cur=bots.length?bots[bots.length-1].innerText.trim():'';
      var typing=!!document.querySelector('.chop-dots');
      if(!typing && cur && cur===last){ stable++; if(stable>=2) break; } else { stable=0; }
      last=cur;
      if(ms.length>before+3) break;
    }
    var all=[...document.querySelectorAll('.chop-msg')];
    var bots2=all.filter(m=>m.className.indexOf('bot')>=0);
    out.push({q:QS[i], a:(bots2.length?bots2[bots2.length-1].innerText.trim():'').slice(0,400)});
    await sleep(400);
  }
  return JSON.stringify(out);
})()
