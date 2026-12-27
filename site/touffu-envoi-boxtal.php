<?php
/**
 * Plugin Name: Touffu Gestion - envoi vers Boxtal
 * Description: Transmet à Boxtal les ventes directes de Touffu Gestion, par une commande au statut « Envoi direct » que l'extension Boxtal Connect synchronise.
 * Version: 1.0.0
 *
 * À placer dans wp-content/mu-plugins/ du site (actif tout seul, rien à cocher).
 *
 *   POST /wp-json/wc-touffu/v1/envoi
 *   { vente, prenom, nom, societe, adresse, adresse2, cp, ville, pays, tel, email, articles: [ { sku, nom, qte, total } ] }
 *   → { ok, id, numero, deja }
 * Accès : clé API WooCommerce ayant le droit de créer des commandes.
 *
 * La vente est déjà enregistrée, encaissée et sortie du stock dans Touffu Gestion. La commande créée ici ne sert qu'à l'expédition :
 *  - statut à part « Envoi direct », compté dans aucun rapport de ventes du site ;
 *  - jamais de mouvement de stock ;
 *  - elle garde ce statut quand Boxtal veut la passer « En cours » (expédiée) ou « Terminée » (livrée) : aucun email au client.
 */

defined( 'ABSPATH' ) || exit;

const TOUFFU_ENVOI_STATUT = 'envoi-direct';
const TOUFFU_ENVOI_META   = '_touffu_vente';

/**
 * Commande créée par Touffu Gestion pour une expédition ?
 *
 * @param mixed $order commande.
 * @return bool
 */
function touffu_envoi_est( $order ) {
	return $order instanceof WC_Order && '' !== (string) $order->get_meta( TOUFFU_ENVOI_META );
}

// Statut « Envoi direct ».
add_filter(
	'woocommerce_register_shop_order_post_statuses',
	function ( $statuts ) {
		$statuts[ 'wc-' . TOUFFU_ENVOI_STATUT ] = array(
			'label'                     => 'Envoi direct',
			'public'                    => false,
			'exclude_from_search'       => false,
			'show_in_admin_all_list'    => true,
			'show_in_admin_status_list' => true,
			/* translators: %s: nombre de commandes */
			'label_count'               => _n_noop( 'Envoi direct <span class="count">(%s)</span>', 'Envois directs <span class="count">(%s)</span>' ),
		);
		return $statuts;
	}
);
add_filter(
	'wc_order_statuses',
	function ( $statuts ) {
		$statuts[ 'wc-' . TOUFFU_ENVOI_STATUT ] = 'Envoi direct';
		return $statuts;
	}
);
add_filter(
	'woocommerce_analytics_excluded_order_statuses',
	function ( $statuts ) {
		$statuts[] = TOUFFU_ENVOI_STATUT;
		return $statuts;
	}
);

// Boxtal change le statut à l'expédition et à la livraison : la commande reste « Envoi direct » (sinon email au client et stock déduit).
add_action(
	'woocommerce_before_order_object_save',
	function ( $order ) {
		if ( touffu_envoi_est( $order ) && in_array( $order->get_status( 'edit' ), array( 'processing', 'completed', 'on-hold' ), true ) ) {
			$order->set_status( TOUFFU_ENVOI_STATUT );
		}
	}
);
// Le stock est géré par Touffu Gestion : ni déduit, ni remis.
foreach ( array( 'woocommerce_can_reduce_order_stock', 'woocommerce_can_restore_order_stock' ) as $touffu_filtre ) {
	add_filter(
		$touffu_filtre,
		function ( $oui, $order ) {
			return touffu_envoi_est( $order ) ? false : $oui;
		},
		10,
		2
	);
}
// La vente est encaissée : Boxtal reçoit « payée ».
add_filter(
	'woocommerce_order_is_paid',
	function ( $oui, $order ) {
		return touffu_envoi_est( $order ) ? true : $oui;
	},
	10,
	2
);

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'wc-touffu/v1',
			'/envoi',
			array(
				'methods'             => 'POST',
				'callback'            => 'touffu_envoi_creer',
				'permission_callback' => function () {
					return function_exists( 'wc_rest_check_post_permissions' ) && wc_rest_check_post_permissions( 'shop_order', 'create' );
				},
			)
		);
	}
);

/**
 * Crée la commande « Envoi direct » d'une vente. Deux appels pour la même vente donnent la même commande.
 *
 * @param WP_REST_Request $request requête.
 * @return array|WP_Error
 */
function touffu_envoi_creer( $request ) {
	$txt = function ( $cle ) use ( $request ) {
		$v = $request->get_param( $cle );
		return is_scalar( $v ) ? substr( sanitize_text_field( (string) $v ), 0, 200 ) : '';
	};

	$vente = $txt( 'vente' );
	if ( ! preg_match( '/^[A-Za-z0-9_-]{3,60}$/', $vente ) ) {
		return new WP_Error( 'touffu_envoi', 'vente invalide', array( 'status' => 400 ) );
	}
	foreach ( array( 'nom', 'adresse', 'cp', 'ville' ) as $cle ) {
		if ( '' === $txt( $cle ) ) {
			return new WP_Error( 'touffu_envoi', "adresse incomplète ($cle)", array( 'status' => 400 ) );
		}
	}

	$deja = wc_get_orders(
		array(
			'type'       => 'shop_order',
			'limit'      => 1,
			'meta_key'   => TOUFFU_ENVOI_META, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
			'meta_value' => $vente, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
		)
	);
	// Vérifié sur la commande elle-même : une recherche qui ignorerait le filtre ne doit pas rendre la commande d'un autre client.
	if ( $deja && (string) $deja[0]->get_meta( TOUFFU_ENVOI_META ) === $vente ) {
		return touffu_envoi_reponse( $deja[0], true );
	}

	try {
		$order = new WC_Order();
		$order->set_created_via( 'touffu-gestion' );
		$order->update_meta_data( TOUFFU_ENVOI_META, $vente );
		$adresse = array(
			'first_name' => $txt( 'prenom' ),
			'last_name'  => $txt( 'nom' ),
			'company'    => $txt( 'societe' ),
			'address_1'  => $txt( 'adresse' ),
			'address_2'  => $txt( 'adresse2' ),
			'postcode'   => $txt( 'cp' ),
			'city'       => $txt( 'ville' ),
			'country'    => strtoupper( $txt( 'pays' ) ) ?: 'FR',
			'phone'      => $txt( 'tel' ),
		);
		foreach ( $adresse as $champ => $valeur ) {
			$order->{"set_billing_$champ"}( $valeur );
			$order->{"set_shipping_$champ"}( $valeur );
		}
		$order->set_billing_email( $txt( 'email' ) );

		$total    = 0;
		$articles = $request->get_param( 'articles' );
		foreach ( is_array( $articles ) ? array_slice( $articles, 0, 100 ) : array() as $a ) {
			$qte = max( 1, (int) ( $a['qte'] ?? 1 ) );
			$ttc = max( 0, round( (float) ( $a['total'] ?? 0 ), 2 ) );
			$sku = sanitize_text_field( (string) ( $a['sku'] ?? '' ) );
			$pid = '' !== $sku ? wc_get_product_id_by_sku( $sku ) : 0;
			$p   = $pid ? wc_get_product( $pid ) : null;

			$ligne = new WC_Order_Item_Product();
			if ( $p ) {
				$ligne->set_product( $p );
			}
			$ligne->set_name( substr( sanitize_text_field( (string) ( $a['nom'] ?? '' ) ), 0, 200 ) ?: 'Article' );
			$ligne->set_quantity( $qte );
			$ligne->set_subtotal( $ttc );
			$ligne->set_total( $ttc );
			$order->add_item( $ligne );
			$total += $ttc;
		}
		$order->set_total( $total );
		$order->set_date_paid( time() );
		$order->set_status( TOUFFU_ENVOI_STATUT );
		$order->save();
	} catch ( Throwable $e ) {
		return new WP_Error( 'touffu_envoi', 'commande refusée : ' . wp_strip_all_tags( $e->getMessage() ), array( 'status' => 400 ) );
	}
	if ( ! $order->get_id() ) {
		return new WP_Error( 'touffu_envoi', 'commande non enregistrée', array( 'status' => 500 ) );
	}
	return touffu_envoi_reponse( $order, false );
}

/**
 * Réponse envoyée à l'appli.
 *
 * @param WC_Order $order commande.
 * @param bool     $deja  la commande existait déjà.
 * @return array
 */
function touffu_envoi_reponse( $order, $deja ) {
	return array(
		'ok'     => true,
		'id'     => $order->get_id(),
		'numero' => (string) $order->get_order_number(),
		'deja'   => $deja,
	);
}
