// ---------------------- TABS ----------------------
document.querySelectorAll('.tab').forEach(tab=>{
    tab.onclick=()=>{
        document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
        document.querySelectorAll('.tabContent').forEach(c=>c.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(tab.dataset.tab).classList.add('active');
    }
});

// ---------------------- THREE.JS ----------------------
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x87bfff);
const camera=new THREE.PerspectiveCamera(65,innerWidth/innerHeight,0.1,100000);
camera.position.set(0,20,40);
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setSize(innerWidth,innerHeight);
document.body.appendChild(renderer.domElement);

// LIGHTS
scene.add(new THREE.AmbientLight(0xffffff,0.5));
const sun=new THREE.DirectionalLight(0xffffff,1.2); sun.position.set(200,400,200); scene.add(sun);

// GROUND
const ground=new THREE.Mesh(new THREE.PlaneGeometry(50000,50000),new THREE.MeshStandardMaterial({color:0x2e7d32}));
ground.rotation.x=-Math.PI/2; scene.add(ground);

// ALTITUDE RINGS
for(let i=1;i<=10;i++){
    const ring=new THREE.Mesh(new THREE.RingGeometry(i*1000-10,i*1000+10,64),
        new THREE.MeshBasicMaterial({color:0xffffff,side:THREE.DoubleSide}));
    ring.rotation.x=-Math.PI/2; scene.add(ring);
}

// ROCKET
const rocket=new THREE.Group();
const body=new THREE.Mesh(new THREE.CylinderGeometry(0.7,0.7,8,24),new THREE.MeshStandardMaterial({color:0xdedede}));
const nose=new THREE.Mesh(new THREE.ConeGeometry(0.7,2,24),new THREE.MeshStandardMaterial({color:0xff4444}));
nose.position.y=5; rocket.add(body); rocket.add(nose);
const flame=new THREE.Mesh(new THREE.ConeGeometry(0.5,2,16),new THREE.MeshBasicMaterial({color:0xffaa00}));
flame.rotation.x=Math.PI; flame.position.y=-5; rocket.add(flame);
rocket.position.y=4; scene.add(rocket);

// ---------------------- PHYSICS ----------------------
let g=9.81, Cd=0.6, Cl=0.05, area=1.2;
let massDry=80, fuelMass=120, mass=200;
let velocity=new THREE.Vector3(), acceleration=new THREE.Vector3();
let running=false, paused=false;
let comOffset=0.2, cpOffset=0.9;
let launchAngle=0;

// ENGINES
const engines={ C6:{thrust:12e3, isp:120}, D12:{thrust:25e3, isp:130}, Merlin:{thrust:845e3, isp:282}, RS25:{thrust:1860e3, isp:366}};

// TRAJECTORY
let trailPoints=[], maxTrailPoints=2000;
const trailMat=new THREE.LineBasicMaterial({color:0xff9800, linewidth:2});
const trailGeom=new THREE.BufferGeometry();
const trail=new THREE.Line(trailGeom,trailMat);
scene.add(trail);

// CHART
const ctx=document.getElementById('chart').getContext('2d');
const chart=new Chart(ctx,{
    type:'line',
    data:{
        labels:[], datasets:[
            {label:'Altitude (m)', data:[], borderColor:'#00ff00', borderWidth:2, backgroundColor:'rgba(0,255,0,0.2)', fill:true},
            {label:'Speed (m/s)', data:[], borderColor:'#ff9900', borderWidth:2, backgroundColor:'rgba(255,153,0,0.2)', fill:true}
        ]
    },
    options:{
        animation:false, responsive:true, maintainAspectRatio:false,
        plugins:{legend:{labels:{color:'white'}}},
        scales:{
            x:{title:{display:true,text:'Time (s)', color:'white'}, ticks:{color:'white'}, grid:{color:'rgba(255,255,255,0.2)'}},
            y:{title:{display:true,text:'Value', color:'white'}, ticks:{color:'white'}, grid:{color:'rgba(255,255,255,0.2)'}}
        }
    }
});

// ---------------------- AUDIO ----------------------
const audioCtx=new AudioContext();
const osc=audioCtx.createOscillator();
const gain=audioCtx.createGain();
osc.type="sawtooth"; osc.connect(gain); gain.connect(audioCtx.destination);
gain.gain.value=0; osc.start();

// ---------------------- FUNCTIONS ----------------------
function start(){running=true; paused=false; audioCtx.resume();}
function pause(){paused=!paused;}
let simTime=0, chartTimer=0;

function reset(){
    rocket.position.set(0,4,0); rocket.rotation.set(0,0,0);
    velocity.set(0,0,0); fuelMass=parseFloat(fuel.value); mass=massDry+fuelMass;
    trailPoints=[]; trailGeom.setFromPoints(trailPoints);
    chart.data.labels=[]; chart.data.datasets.forEach(d=>d.data=[]); simTime=0;
    running=false; gain.gain.value=0;
}

// WIND & DENSITY
function density(y){return Math.max(0.15,1.225*Math.exp(-y/8500));}
function wind(y){
    if(y<1000) return new THREE.Vector3(parseFloat(wind1.value),0,0);
    if(y<3000) return new THREE.Vector3(parseFloat(wind2.value),0,0);
    return new THREE.Vector3(parseFloat(wind3.value),0,0);
}

// ---------------------- ANIMATION ----------------------
let lastTime=performance.now();
function animate(){
    requestAnimationFrame(animate);
    const now=performance.now();
    const dt=(now-lastTime)/1000; lastTime=now;

    Cd=parseFloat(cd.value); Cl=parseFloat(cl.value);
    massDry=parseFloat(dryMass.value); mass=massDry+fuelMass;
    comOffset=parseFloat(com.value); cpOffset=parseFloat(cp.value);
    launchAngle=parseFloat(launchAngle.value);

    const engine=engines[engineSelect.value];

    if(running && !paused){
        // Fuel burn
        if(fuelMass>0){ const mdot=engine.thrust/(engine.isp*g); fuelMass-=mdot*dt; mass=massDry+fuelMass; }

        // Forces
        const windV=wind(rocket.position.y);
        const vRel=velocity.clone().sub(windV);
        const rho=density(rocket.position.y);
        const drag=vRel.clone().multiplyScalar(-0.5*rho*Cd*area*vRel.length());
        const lift=new THREE.Vector3(-vRel.z*Cl,0,vRel.x*Cl);
        const thrustVec=fuelMass>0?new THREE.Vector3(0,engine.thrust,0):new THREE.Vector3();
        const gravity=new THREE.Vector3(0,-mass*g,0);

        // Torque from COM-CP offset
        rocket.rotation.z+=(cpOffset-comOffset)*vRel.x*0.0005;

        // Update acceleration, velocity, position
        acceleration.copy(thrustVec.add(drag).add(lift).add(gravity).divideScalar(mass));
        velocity.add(acceleration.clone().multiplyScalar(dt));
        rocket.position.add(velocity.clone().multiplyScalar(dt));

        flame.visible=fuelMass>0;
        gain.gain.value=fuelMass>0?0.05:0; osc.frequency.value=200+velocity.length()*2;

        // Trajectory
        if(trajVis.value==='yes'){
            trailPoints.push(rocket.position.clone());
            if(trailPoints.length>maxTrailPoints) trailPoints.shift();
            trailGeom.setFromPoints(trailPoints);
        }

        // CHART
        chartTimer += dt;
        simTime += dt;
        if(chartTimer >= 0.05){
            chartTimer=0;
            chart.data.labels.push(simTime.toFixed(1));
            chart.data.datasets[0].data.push(rocket.position.y.toFixed(1));
            chart.data.datasets[1].data.push(velocity.length().toFixed(1));
            if(chart.data.labels.length>300){
                chart.data.labels.shift();
                chart.data.datasets.forEach(d=>d.data.shift());
            }
            chart.update();
        }
    }

    camera.position.y=rocket.position.y+20; camera.lookAt(rocket.position);

    telemetry.innerHTML=`
        Altitude: ${rocket.position.y.toFixed(1)} m<br>
        Speed: ${velocity.length().toFixed(1)} m/s<br>
        Vertical: ${velocity.y.toFixed(1)} m/s<br>
        Fuel: ${fuelMass.toFixed(1)} kg<br>
        Thrust: ${(engine.thrust/1000).toFixed(0)} kN<br>
        COM: ${comOffset.toFixed(2)} m, CP: ${cpOffset.toFixed(2)} m
    `;

    renderer.render(scene,camera);
}
animate();

window.addEventListener("resize",()=>{
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
});
