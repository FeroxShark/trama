// Los dibujos del menú del clip en el celular (MenuClip.tsx). Una sola familia, en 40×40: figuras macizas y redondeadas, el fondo del
// objeto en un tono hondo de su color, el frente en el color pleno y el detalle en blanco o en tinta. Cada color es de una sola opción y la
// forma la dice sin color. Las piezas con `class="g-*"` son las que se mueven al apretar (adjuntar-celular.css).

const marco = (clase: string, hijos: React.ReactNode) => (
  <svg className={`adj-dibujo ${clase}`} width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
    {hijos}
  </svg>
);

/** Dos copias en papel, una encima de la otra. Al apretar se abren en abanico. */
export const DibujoFotos = () =>
  marco(
    "d-fotos",
    <>
      <g className="g-atras">
        <rect className="hondo" x="5" y="5" width="23" height="25" rx="6" />
      </g>
      <g className="g-frente">
        <rect className="pleno" x="11" y="9" width="24" height="26" rx="6.5" />
        <circle className="g-sol claro" cx="27.5" cy="17" r="3.2" />
        <path className="tinta" d="M14.5 29.5l6-7.4a1.7 1.7 0 0 1 2.6 0l3.4 4 1.6-1.7a1.7 1.7 0 0 1 2.5 0l1.9 2.2v1.2a3.5 3.5 0 0 1-3.500 3.5H18a3.5 3.5 0 0 1-3.500-1.800z" />
      </g>
    </>,
  );

/** Una cámara de lente grande. Al apretar baja el obturador, se cierra el diafragma y salta el destello. */
export const DibujoCamara = () =>
  marco(
    "d-camara",
    <>
      <rect className="g-boton claro" x="27" y="5.500" width="8" height="7" rx="2.500" />
      <path className="hondo" d="M11.500 11l2.600-4.200A3 3 0 0 1 16.700 5.400h5.600a3 3 0 0 1 2.600 1.400L27.500 11z" />
      <rect className="pleno" x="3" y="9.500" width="34" height="26" rx="8.500" />
      <circle className="tinta" cx="19" cy="22.500" r="9.500" />
      <circle className="g-lente pleno" cx="19" cy="22.500" r="5.800" />
      <circle className="claro" cx="16.800" cy="20.300" r="1.800" />
      <circle className="g-destello claro" cx="31" cy="16" r="2.200" />
    </>,
  );

/** Una carpeta con una hoja adentro. Al apretar la tapa cede y la hoja se asoma. */
export const DibujoArchivos = () =>
  marco(
    "d-archivos",
    <>
      <path className="hondo" d="M4 11a5 5 0 0 1 5-5h6.200a4 4 0 0 1 2.900 1.200L20.600 10H31a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" />
      <g className="g-hoja">
        <rect className="claro" x="10.500" y="12" width="19" height="19" rx="3.500" />
        <path className="renglon" d="M14.500 16.500h11M14.500 20.500h7" />
      </g>
      <path className="g-tapa pleno" d="M4 22.500a5 5 0 0 1 5-5h22a5 5 0 0 1 5 5V29a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" />
    </>,
  );

/** El portapapeles. Al apretar la hoja cae adentro. */
export const DibujoPegar = () =>
  marco(
    "d-pegar",
    <>
      <rect className="hondo" x="7" y="7" width="26" height="29" rx="7" />
      <g className="g-cae">
        <rect className="pleno" x="11.500" y="13" width="17" height="18.500" rx="4" />
        <path className="trazo" d="M20 17.500v8.500m-4-3.800 4 4 4-4" />
      </g>
      <rect className="g-pinza claro" x="14" y="3.500" width="12" height="8" rx="3.200" />
    </>,
  );
