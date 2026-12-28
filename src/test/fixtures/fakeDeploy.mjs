const args = process.argv.slice(2);
if (args.includes('--fail')) {
	console.error('Syntax error. : synthetic.xfdl [Line : 1]');
	console.log('====== Finish generating ( 0.01 sec ) : Success 0, Fail 1, Copy 0, Skip 0 ======');
	process.exit(1);
}
console.log('====== Start generating ======');
console.log('====== Finish generating ( 0.01 sec ) : Success 1, Fail 0, Copy 0, Skip 0 ======');
