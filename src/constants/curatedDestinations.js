const pexels = (id) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=600`;

/*
 * Curated "Around the world" picks for each home-screen category: famous,
 * always-right destinations (no search needed). `country` is the line under
 * the name: the country, or for a country itself its region (Maldives:
 * Indian Ocean), so every card has two lines.
 * placeId is Google's id, used to open its page.
 * image is a free photo of the place (a Pexels link, or a public domain picture
 * shipped with the app), so this grid never loads Google's paid photos. Check a
 * new one by eye: stock captions often name the wrong place.
 * kind: "place" marks a single spot (a monument, a beach, a national park),
 * which opens its place page; the rest are areas (a country, an island, a
 * city) and open the destination page.
 */
export const CURATED_DESTINATIONS = {
  beaches: [
    { placeId: "ChIJvXv7qr-ZtSQRiWKVgeEJRUE", name: "Maldives", country: "Indian Ocean", image: pexels(1287460) },
    { placeId: "ChIJK6Wf3FO8vXYRWcWLFrt275s", name: "Bora Bora", country: "French Polynesia", image: pexels(1174732) },
    { placeId: "ChIJoQ8Q6NNB0S0RkOYkS7EPkSQ", name: "Bali", country: "Indonesia", image: pexels(34136174) },
    { placeId: "ChIJQbc2YxC6vzsRkkDzYv-H-Oo", name: "Goa", country: "India", image: pexels(32262472) },
    { placeId: "ChIJT1JixOIxUDARIbo9BoWayuk", name: "Phuket", country: "Thailand", image: pexels(14659902) },
    { placeId: "ChIJ6bzjBc7NmRQR26Hvu5LB9Ak", name: "Santorini", country: "Greece", image: pexels(1010657) },
    { placeId: "ChIJO62-cP0hXCIR99pJ06DQ0zI", name: "Seychelles", country: "Indian Ocean", image: pexels(5044923) },
    { placeId: "ChIJSyrkEAPUT48Rt5r_k9vA7Q4", name: "Tulum", country: "Mexico", image: pexels(5992273) },
    { placeId: "ChIJoaPzNjlU2GsRHk5q-HH-i4A", name: "Whitehaven Beach", country: "Australia", kind: "place", image: pexels(33698814) },
    { placeId: "ChIJc71Xzq2VOxMRAN4sOt-UAsE", name: "Amalfi Coast", country: "Italy", image: pexels(31300373) },
    { placeId: "ChIJyz62I7rQXBgRjhP8bqtIyFI", name: "Zanzibar", country: "Tanzania", image: pexels(4860995) },
    { placeId: "ChIJ505LMi88pTMRNtptXh7oOKc", name: "Boracay", country: "Philippines", image: pexels(68493) },
  ],
  mountains: [
    { placeId: "ChIJzeUuKaI1j0cRcG8ZQIj_AAQ", name: "Zermatt", country: "Switzerland", image: pexels(34530883) },
    { placeId: "ChIJ_UoMkUXKcFMRY5Ss2r6ur8o", name: "Banff", country: "Canada", image: pexels(2662116) },
    { placeId: "ChIJB6_bgwEbpb0RWM4aRVcmn70", name: "Torres del Paine National Park", country: "Chile", kind: "place", image: pexels(18511599) },
    { placeId: "ChIJOXF947yG_TgRx4rS2g-ZwsY", name: "Ladakh", country: "India", image: pexels(14477905) },
    { placeId: "ChIJMRTS-V9DeEcRu9n4gwcnT2c", name: "Dolomites", country: "Italy", image: pexels(18676423) },
    { placeId: "ChIJmcj9QppiGWAR36TzFsn8oaY", name: "Mount Fuji", country: "Japan", kind: "place", image: pexels(209798) },
    { placeId: "ChIJ5y7-LQZMiUcRgKO65CqrCAQ", name: "Chamonix", country: "France", image: pexels(34605838) },
    { placeId: "ChIJX96o1_Ed1akRAKZ5hIbvAAU", name: "Queenstown", country: "New Zealand", image: pexels(2302636) },
    { placeId: "ChIJP9A_FgiHBDkRzXZQvg6oKYE", name: "Manali", country: "India", image: pexels(31776512) },
    { placeId: "ChIJBahuOVr8ORgRAWzqjkccdI4", name: "Mount Kilimanjaro", country: "Tanzania", kind: "place", image: pexels(26924191) },
    { placeId: "ChIJxeyK9Z3wloAR_gOA7SycJC0", name: "Yosemite National Park", country: "USA", kind: "place", image: pexels(29672606) },
    { placeId: "ChIJBRqSMWqZUxQRAL4CTPEaEZw", name: "Interlaken", country: "Switzerland", image: pexels(13818274) },
  ],
  cities: [
    { placeId: "ChIJD7fiBh9u5kcRYJSMaMOCCwQ", name: "Paris", country: "France", image: pexels(20413635) },
    { placeId: "ChIJ51cu8IcbXWARiRtXIothAS4", name: "Tokyo", country: "Japan", image: pexels(2614818) },
    { placeId: "ChIJOwg_06VPwokRYv534QaPC8g", name: "New York", country: "USA", image: pexels(28448969) },
    { placeId: "ChIJdd4hrwug2EcRmSrV3Vo6llI", name: "London", country: "UK", image: pexels(460672) },
    { placeId: "ChIJu46S-ZZhLxMROG5lkwZ3D7k", name: "Rome", country: "Italy", image: pexels(753639) },
    { placeId: "ChIJ5TCOcRaYpBIRCmZHTz37sEQ", name: "Barcelona", country: "Spain", image: pexels(20879466) },
    { placeId: "ChIJawhoAASnyhQR0LABvJj-zOE", name: "Istanbul", country: "Turkey", image: pexels(32406438) },
    { placeId: "ChIJdZOLiiMR2jERxPWrUs9peIg", name: "Singapore", country: "Southeast Asia", image: pexels(32499418) },
    { placeId: "ChIJRcbZaklDXz4RYlEphFBu5r0", name: "Dubai", country: "UAE", image: pexels(33687795) },
    { placeId: "ChIJO_PkYRozGQ0R0DaQ5L3rAAQ", name: "Lisbon", country: "Portugal", image: pexels(3452826) },
    { placeId: "ChIJ8cM8zdaoAWARPR27azYdlsA", name: "Kyoto", country: "Japan", image: pexels(7526805) },
    { placeId: "ChIJ1-4miA9QzB0Rh6ooKPzhf2g", name: "Cape Town", country: "South Africa", image: pexels(35398305) },
  ],
  historical: [
    { placeId: "ChIJVVVViV-abZERJxqgpA43EDo", name: "Machu Picchu", country: "Peru", kind: "place", image: pexels(2929906) },
    { placeId: "ChIJsbYaAjBpARURueCjw3tpOuQ", name: "Petra", country: "Jordan", kind: "place", image: pexels(18717329) },
    { placeId: "ChIJrRMgU7ZhLxMRxAOFkC7I8Sg", name: "Colosseum", country: "Italy", kind: "place", image: pexels(1797161) },
    { placeId: "ChIJLSea6ooWEDERjUGwVxGoqz4", name: "Angkor Wat", country: "Cambodia", kind: "place", image: require('../../assets/places/angkor-wat.jpg') },
    { placeId: "ChIJbf8C1yFxdDkR3n12P4DkKt0", name: "Taj Mahal", country: "India", kind: "place", image: pexels(3881104) },
    { placeId: "ChIJzbs54n1PWBQRizZuWjV0dMo", name: "Pyramids of Giza", country: "Egypt", kind: "place", image: pexels(71241) },
    { placeId: "ChIJzyx_aNch8TUR3yIFlZslQNA", name: "Great Wall of China", country: "China", kind: "place", image: pexels(3262994) },
    { placeId: "ChIJ86z1Nxi9oRQR9g3r9ULAl1w", name: "Acropolis of Athens", country: "Greece", kind: "place", image: pexels(20139253) },
    { placeId: "ChIJI-hLXdl_tzsRuDbfdlDgUm4", name: "Hampi", country: "India", image: pexels(37626167) },
    { placeId: "ChIJM_iYoLk4UY8RRQ11MHWmcA8", name: "Chichén Itzá", country: "Mexico", kind: "place", image: pexels(17182240) },
    { placeId: "ChIJi3lwCZyTC0cRkEAWZg-vAAQ", name: "Prague", country: "Czechia", image: pexels(29986005) },
    { placeId: "ChIJO7l_l7f8cQ0Rf6IhEu_RjYA", name: "Alhambra", country: "Spain", kind: "place", image: pexels(33524255) },
  ],
  islands: [
    { placeId: "ChIJvXv7qr-ZtSQRiWKVgeEJRUE", name: "Maldives", country: "Indian Ocean", image: pexels(678725) },
    { placeId: "ChIJyXRE-U1QfCERMdBrEcLZA0I", name: "Mauritius", country: "Indian Ocean", image: pexels(17937827) },
    { placeId: "ChIJO62-cP0hXCIR99pJ06DQ0zI", name: "Seychelles", country: "Indian Ocean", image: pexels(5044923) },
    { placeId: "ChIJQ2Dro1Ir0kgRmkXB5TQEim8", name: "Iceland", country: "North Atlantic", image: pexels(2454681) },
    { placeId: "ChIJnR5a9jxZ4joRjNPiALSkPeE", name: "Sri Lanka", country: "South Asia", image: pexels(2403209) },
    { placeId: "ChIJ8w9lKw-gZDARLMv8SFYFgM4", name: "Andaman and Nicobar Islands", country: "India", image: pexels(29175703) },
    { placeId: "ChIJ3WFMzEorVXkRfz4R3EHnQ8w", name: "Maui", country: "USA", image: pexels(3948134) },
    { placeId: "ChIJXdw8cP2QGW4Rk1vvRpkxnJ4", name: "Fiji", country: "South Pacific", image: pexels(33715477) },
    { placeId: "ChIJkZs88LS4ohQRobR5Hkdk0Xg", name: "Mykonos", country: "Greece", image: pexels(12177514) },
    { placeId: "ChIJvyyfMe6SqpoR8kaYg2O8vpU", name: "Galapagos Islands", country: "Ecuador", image: pexels(18451271) },
    { placeId: "ChIJyz62I7rQXBgRjhP8bqtIyFI", name: "Zanzibar", country: "Tanzania", image: pexels(4860995) },
    { placeId: "ChIJK6Wf3FO8vXYRWcWLFrt275s", name: "Bora Bora", country: "French Polynesia", image: pexels(30422271) },
  ],
  wildlife: [
    { placeId: "ChIJ0cbagNbNMhgRRTnrnfNXoS4", name: "Serengeti National Park", country: "Tanzania", kind: "place", image: pexels(29003459) },
    { placeId: "ChIJsf0xSqboLBgREMTD4IeVaik", name: "Maasai Mara National Reserve", country: "Kenya", kind: "place", image: pexels(28972656) },
    { placeId: "ChIJoaA1xZZIwx4Re3hnH9NOUJo", name: "Kruger National Park", country: "South Africa", kind: "place", image: pexels(32649773) },
    { placeId: "ChIJvyyfMe6SqpoR8kaYg2O8vpU", name: "Galapagos Islands", country: "Ecuador", image: pexels(914794) },
    { placeId: "ChIJF1XWaPbYcTkRJcm6YIv3uW4", name: "Ranthambore National Park", country: "India", kind: "place", image: pexels(11934062) },
    { placeId: "ChIJ______8kCjkR1z8lPS23FzA", name: "Jim Corbett National Park", country: "India", kind: "place", image: pexels(5107270) },
    { placeId: "ChIJ2xLeZ6ZuVhkR03NC4quXTfY", name: "Okavango Delta", country: "Botswana", kind: "place", image: pexels(5267250) },
    { placeId: "ChIJVVVVVVXlUVMRu-GPNDD5qKw", name: "Yellowstone National Park", country: "United States", kind: "place", image: pexels(8119761) },
    { placeId: "ChIJVz2vJLT7RDcRYhNwLU9RFk0", name: "Kaziranga National Park", country: "India", kind: "place", image: require('../../assets/places/kaziranga.jpg') },
    { placeId: "ChIJiRn8ZqLgUBkRzkOtY-UK3Ko", name: "Chobe National Park", country: "Botswana", kind: "place", image: pexels(5125390) },
    { placeId: "ChIJuZGsKfP4tC0RYtHgcIgHobE", name: "Komodo National Park", country: "Indonesia", kind: "place", image: pexels(8856172) },
    { placeId: "ChIJt1lpPO6lhjkRRC-6SOORAWA", name: "Bandhavgarh National Park", country: "India", kind: "place", image: pexels(15090508) },
  ],
};
