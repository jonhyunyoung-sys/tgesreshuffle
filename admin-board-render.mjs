const keyOf=node=>{
  if(node.nodeType!==1)return null;
  for(const name of ['data-group','data-slot','data-card-member','data-own-dock'])if(node.hasAttribute(name))return name+':'+node.getAttribute(name);
  return null;
};
const compatible=(a,b)=>a&&a.nodeType===b.nodeType&&(a.nodeType!==1||a.tagName===b.tagName);
export function reconcileBoardNodes(board,next,{preserveChildren=()=>false}={}){
  const keyed=new Map();let changes=0;
  function index(node){for(const child of Array.from(node.childNodes)){const key=keyOf(child);if(key)keyed.set(key,child);index(child);}}
  index(board);
  function attributes(node,wanted){
    for(const attr of Array.from(node.attributes))if(!wanted.hasAttribute(attr.name)){node.removeAttribute(attr.name);changes++;}
    for(const attr of Array.from(wanted.attributes))if(node.getAttribute(attr.name)!==attr.value){node.setAttribute(attr.name,attr.value);changes++;}
  }
  function children(parent,wanted){
    if(preserveChildren(parent))return;
    let cursor=parent.firstChild;
    for(const desired of Array.from(wanted.childNodes)){
      const key=keyOf(desired);let node=key?keyed.get(key):!keyOf(cursor||{})&&compatible(cursor,desired)?cursor:null;
      if(!compatible(node,desired)){node=desired.cloneNode(false);changes++;}
      if(node!==cursor){parent.insertBefore(node,cursor);changes++;}
      if(node.nodeType===1){attributes(node,desired);children(node,desired);}
      else if(node.nodeValue!==desired.nodeValue){node.nodeValue=desired.nodeValue;changes++;}
      cursor=node.nextSibling;
    }
    while(cursor){const next=cursor.nextSibling;parent.removeChild(cursor);changes++;cursor=next;}
  }
  children(board,next);return changes;
}
export function createAdminBoardRenderer(board,{createTemplate=null,preserveChildren=()=>false}={}){
  let lastHTML=null,lastFirst=null;
  return {
    invalidate(){lastHTML=null;},
    render(html){
      if(!board.childNodes||!createTemplate&&typeof globalThis.document?.createElement!=='function'){if(board.innerHTML===html)return false;board.innerHTML=html;lastHTML=html;return true;}
      if(lastHTML===html&&board.firstChild===lastFirst)return false;
      const template=createTemplate?createTemplate():document.createElement('template');template.innerHTML=html;
      const active=board.ownerDocument?.activeElement,focused=active&&board.contains(active),changes=reconcileBoardNodes(board,template.content,{preserveChildren});
      if(focused&&board.contains(active)&&board.ownerDocument.activeElement!==active)active.focus({preventScroll:true});
      lastHTML=html;lastFirst=board.firstChild;return changes>0;
    }
  };
}
