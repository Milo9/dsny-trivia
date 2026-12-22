const fs=require('node:fs');
const net=require('node:net');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const env={...process.env,FIREBASE_CLI_DISABLE_TELEMETRY:'1',FIREBASE_EMULATORS_PATH:path.join(root,'.tools','firebase')};
const portable=path.join(root,'.tools','jre');
if(process.platform==='win32' && fs.existsSync(portable)) {
  const folder=fs.readdirSync(portable).find(name=>fs.existsSync(path.join(portable,name,'bin','java.exe')));
  if(folder) {
    env.JAVA_HOME=path.join(portable,folder);
    const pathKey=Object.keys(env).find(key=>key.toLowerCase()==='path') || 'PATH';
    env[pathKey]=path.join(env.JAVA_HOME,'bin')+path.delimiter+(env[pathKey] || '');
  }
}
const cli=path.join(root,'node_modules','firebase-tools','lib','bin','firebase.js');
const {host,port}=require('../firebase.json').emulators.firestore;

function runTests() {
  const result=spawnSync(process.execPath,[cli,'emulators:exec','--only','firestore','--project','demo-disney-trivia',
    `"${process.execPath}" --test test/firestore.emulator.test.js`],{cwd:root,env,stdio:'inherit'});
  if(result.error)console.error(result.error.message);
  process.exit(result.status ?? 1);
}

// Another local dev server may use the same port. Say so, instead of a Firebase stack of errors.
const probe=net.connect({host,port});
probe.setTimeout(2000,()=>{probe.destroy();runTests();});
probe.once('error',()=>runTests());
probe.once('connect',()=>{
  probe.destroy();
  console.error(`Port ${port} is already in use, so the Firestore emulator can't start and its tests did NOT run. `
    +`Stop the program using it (often another project's local test server), then run this again. `
    +`To find it: Get-NetTCPConnection -LocalPort ${port} -State Listen`);
  process.exit(1);
});
