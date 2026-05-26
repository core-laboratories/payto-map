const API_URL = "https://map.payto.onl/api/v1/locations?city=Bratislava&payment=Alipay";

async function main(): Promise<void> {
	const response = await fetch(API_URL);

	if (!response.ok) {
		throw new Error(`Request failed: ${response.status} ${response.statusText}`);
	}

	const geojson = await response.json();
	console.log(JSON.stringify(geojson, null, 2));
}

void main();
