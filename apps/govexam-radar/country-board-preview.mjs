// Read-only version preview on the canonical staging Worker. No scheduled handler.
import {loadRegional} from './board-regional.mjs';
import {countryBoard} from './country-board.mjs';
export default {
  fetch(request,env) {
    if(!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
    if(!['/','/jobs'].includes(new URL(request.url).pathname)) return new Response(null,{status:404});
    return countryBoard(request,env.DB,null,undefined,loadRegional);
  }
};
