import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const lock=JSON.parse(fs.readFileSync('package-lock.json','utf8'));
for(const [path,p] of Object.entries(lock.packages)){
 if(!path)continue;
 const name=path.replace(/^node_modules\//,'');
 const dist=JSON.parse(execFileSync('npm',['view',name+'@'+p.version,'dist','--json','--registry=https://registry.npmjs.org'],{encoding:'utf8'}));
 if(dist.tarball!==p.resolved||!/^sha512-/.test(dist.integrity))throw Error('Unexpected registry metadata: '+name);
 if(p.integrity&&p.integrity!==dist.integrity)throw Error('Integrity mismatch: '+name);
 p.integrity=dist.integrity;
 console.log(name+'@'+p.version+' '+p.integrity);
}
fs.writeFileSync('package-lock.json',JSON.stringify(lock,null,2)+'\n');
