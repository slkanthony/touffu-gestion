<?php
/**
 * Plugin Name: Touffu Gestion - suivi Boxtal
 * Description: Donne à Touffu Gestion le suivi d'expédition affiché par l'extension Boxtal Connect sur la page d'une commande.
 * Version: 1.0.0
 *
 * À placer dans wp-content/mu-plugins/ du site (actif tout seul, rien à cocher).
 *
 * L'extension Boxtal n'enregistre PAS le suivi dans la commande : elle le demande à Boxtal à chaque affichage de la page, avec la clé
 * créée quand le site a été relié à Boxtal. Ce fichier fait la même demande, par l'extension, et renvoie le résultat en JSON :
 *   GET /wp-json/wc-touffu/v1/suivi/{id de commande}
 * Accès : clé API WooCommerce ayant le droit de lire les commandes (l'espace de noms « wc- » active cette connexion). Lecture seule.
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'wc-touffu/v1',
			'/suivi/(?P<id>\d+)',
			array(
				'methods'             => 'GET',
				'callback'            => 'touffu_suivi_boxtal',
				'permission_callback' => function ( $request ) {
					return function_exists( 'wc_rest_check_post_permissions' )
						&& wc_rest_check_post_permissions( 'shop_order', 'read', (int) $request['id'] );
				},
			)
		);
	}
);

/**
 * Suivi d'une commande : { ok, envois: [ { ref, colis: [ { ref, url, etapes: [ { date, label } ] } ] } ] }.
 * envois vide = Boxtal ne connaît pas (encore) d'envoi pour cette commande, ou n'a pas répondu.
 *
 * @param WP_REST_Request $request requête.
 * @return WP_REST_Response|WP_Error
 */
function touffu_suivi_boxtal( $request ) {
	$id = (int) $request['id'];
	if ( ! wc_get_order( $id ) ) {
		return new WP_Error( 'touffu_commande', 'commande introuvable', array( 'status' => 404 ) );
	}
	$api = '\Boxtal\BoxtalConnectWoocommerce\Util\Shipping_Api_Util';
	if ( ! is_callable( array( $api, 'get_order' ) ) ) {
		return new WP_Error( 'touffu_boxtal', 'extension Boxtal Connect absente ou modifiée', array( 'status' => 501 ) );
	}
	try {
		$suivi = call_user_func( array( $api, 'get_order' ), $id );
	} catch ( Throwable $e ) {
		return new WP_Error( 'touffu_boxtal', 'lecture du suivi impossible', array( 'status' => 502 ) );
	}

	$envois = array();
	foreach ( touffu_suivi_liste( $suivi, 'shipmentsTracking' ) as $envoi ) {
		$colis = array();
		foreach ( touffu_suivi_liste( $envoi, 'parcelsTracking' ) as $c ) {
			$etapes = array();
			foreach ( touffu_suivi_liste( $c, 'trackingEvents' ) as $e ) {
				// Même heure que sur la page de la commande (l'extension affiche la date telle que Boxtal la donne).
				$date     = date_create( (string) ( $e->date ?? '' ) );
				$etapes[] = array(
					'date'  => $date && ! empty( $e->date ) ? $date->format( 'Y-m-d\TH:i:s' ) : '',
					'label' => (string) ( $e->message ?? '' ),
				);
			}
			$colis[] = array(
				'ref'    => (string) ( $c->reference ?? '' ),
				'url'    => esc_url_raw( (string) ( $c->trackingUrl ?? '' ), array( 'https', 'http' ) ),
				'etapes' => $etapes,
			);
		}
		$envois[] = array(
			'ref'   => (string) ( $envoi->reference ?? '' ),
			'colis' => $colis,
		);
	}
	$reponse = new WP_REST_Response(
		array(
			'ok'     => true,
			'envois' => $envois,
		)
	);
	$reponse->header( 'Cache-Control', 'no-store' );
	return $reponse;
}

/**
 * Liste d'objets rangée sous une propriété, ou tableau vide.
 *
 * @param mixed  $objet objet lu chez Boxtal.
 * @param string $cle   propriété.
 * @return array
 */
function touffu_suivi_liste( $objet, $cle ) {
	return is_object( $objet ) && isset( $objet->$cle ) && is_array( $objet->$cle ) ? array_filter( $objet->$cle, 'is_object' ) : array();
}
