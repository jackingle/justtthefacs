const $=id=>document.getElementById(id);
async function tab(){return (await chrome.tabs.query({active:true,currentWindow:true}))[0]}
function status(t){$('status').textContent=t}
$('start').onclick=async()=>{try{$('start').disabled=true;const t=await tab();if(!t?.id)throw Error('No active tab.');await chrome.scripting.executeScript({target:{tabId:t.id},files:['content.js']});window.close()}catch(e){status('Could not start on this page. Open a normal video website (e.g. YouTube) and try again.');$('start').disabled=false}};
$('stop').onclick=async()=>{try{const t=await tab();await chrome.tabs.sendMessage(t.id,{type:'jtf-stop'});window.close()}catch{status('No overlay is running on this tab.')}};
$('local').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('lab.html')});

$('deep').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('deep.html')});
